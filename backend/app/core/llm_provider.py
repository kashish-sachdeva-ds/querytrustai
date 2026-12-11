"""
Configurable LLM Provider layer for natural-language query translation.

Supports:
1. DemoLLMProvider: Deterministic, offline, compositional demo provider.
2. GeminiLLMProvider: Direct Google Gemini API via REST (when GEMINI_API_KEY is configured).
3. OpenAICompatibleLLMProvider: OpenAI or compatible API endpoints (when OPENAI_API_KEY is configured).

Enforces:
- Structured JSON output conforming to StructuredLLMResponse.
- Multi-turn conversation history preservation across follow-up questions.
- Clarification requests on ambiguous terms (e.g. 'high-risk', 'unhealthy').
- Polite rejection of unsupported business concepts (e.g. 'revenue', 'churn').
- Clear labeling of provider mode (no simulated claims of live inference).
"""

import asyncio
import re
import json
import logging
from abc import ABC, abstractmethod
from typing import Optional, List, Dict, Any, Tuple
import httpx
from pydantic import BaseModel, Field, ValidationError

from app.config import Settings, get_settings
from app.core.semantic_catalog import (
    SEMANTIC_CATALOG,
    get_catalog_prompt_context,
    get_dynamic_schema_prompt_context,
)

logger = logging.getLogger("querytrust.llm")


# [FLOW 2.1] Strict JSON contract every LLM provider must return (never raw free-form SQL text)
class StructuredLLMResponse(BaseModel):
    intent_status: str = Field(..., description="'ready', 'clarification_needed', or 'unsupported'")
    interpreted_question: str
    clarification_question: Optional[str] = None
    sql: Optional[str] = None
    assumptions: List[str] = Field(default_factory=list)
    business_terms_used: List[str] = Field(default_factory=list)


# [FLOW 2.2] Abstract provider interface allowing Demo, Gemini, or OpenAI-compatible models to swap cleanly
class BaseLLMProvider(ABC):
    def __init__(self, name: str, model: str, is_demo: bool = False):
        self.name = name
        self.model = model
        self.is_demo = is_demo
        self.prompt_version = "v1.1"

    @abstractmethod
    async def generate_sql_preview(
        self,
        question: str,
        history: Optional[List[Dict[str, str]]] = None,
        schema_context: Optional[Dict[str, Any]] = None,
    ) -> StructuredLLMResponse:
        pass


CITIES_MAP: Dict[str, str] = {
    "new york": "New York",
    "nyc": "New York",
    "boston": "Boston",
    "chicago": "Chicago",
    "dallas": "Dallas",
    "austin": "Austin",
    "san francisco": "San Francisco",
    "seattle": "Seattle",
    "denver": "Denver",
    "atlanta": "Atlanta",
    "miami": "Miami",
    "philadelphia": "Philadelphia",
    "washington": "Washington",
    "phoenix": "Phoenix",
    "detroit": "Detroit",
    "minneapolis": "Minneapolis",
    "toronto": "Toronto",
    "london": "London",
    "frankfurt": "Frankfurt",
    "tokyo": "Tokyo",
    "singapore": "Singapore",
}

VENDORS_MAP: Dict[str, str] = {
    "netedge": "NetEdge Systems",
    "netedge systems": "NetEdge Systems",
    "omninet": "OmniNet",
    "packetflow": "PacketFlow",
    "skylink": "SkyLink Networks",
    "skylink networks": "SkyLink Networks",
}

MODELS_LIST: List[str] = [
    "EdgeRouter-X4",
    "EdgeCore-9000",
    "EdgeSwitch-48P",
    "OmniSwitch-500",
    "OmniRoute-200",
    "OmniGuard-FW",
    "PF-Access-100",
    "PF-Gateway-Pro",
    "PF-Firewall-5000",
    "SkyBridge-300",
    "SkySwitch-24G",
    "SkyCore-800",
]

DEVICE_TYPE_PATTERNS: List[Tuple[str, str]] = [
    (r"\baccess[\s_-]?points?\b|\baps?\b", "Access Point"),
    (r"\brouters?\b", "Router"),
    (r"\bswitch(?:es)?\b", "Switch"),
    (r"\bfirewalls?\b", "Firewall"),
    (r"\bgateways?\b", "Gateway"),
]

EVENT_TYPE_MAP: List[Tuple[str, str]] = [
    (r"\bfirmware upgrade\b", "Firmware Upgrade"),
    (r"\b(?:interface\s+)?flapping\b|\bflap\b", "Interface Flapping"),
    (r"\bpower\s*supply\b", "Power Supply Alert"),
    (r"\bconfig(?:uration)?\s*drift\b", "Configuration Drift"),
    (r"\boverheating\b", "Overheating Warning"),
    (r"\bhardware\s*fault\b|\bfault\b", "Hardware Fault"),
    (r"\bport\s*security\b", "Port Security Violation"),
    (r"\bbgp\b", "BGP Flap"),
]

MONTH_MAP: Dict[str, int] = {
    "january": 1, "jan": 1,
    "february": 2, "feb": 2,
    "march": 3, "mar": 3,
    "april": 4, "apr": 4,
    "may": 5,
    "june": 6, "jun": 6,
    "july": 7, "jul": 7,
    "august": 8, "aug": 8,
    "september": 9, "sep": 9, "sept": 9,
    "october": 10, "oct": 10,
    "november": 11, "nov": 11,
    "december": 12, "dec": 12,
}

EXTRA_UNSUPPORTED_TERMS = [
    "weather", "bitcoin", "crypto", "stock", "recipe", "joke", "movie",
    "kubernetes", "pod", "pods", "docker", "payroll", "invoice", "invoices",
    "sales", "tax", "budget", "marketing", "hr",
]


def _extract_numeric_condition(text: str, keywords: List[str]) -> Optional[Tuple[str, float]]:
    """Extracts a comparison operator and threshold near any of the given metric keywords."""
    kw_group = "|".join(re.escape(k) for k in keywords)
    patterns = [
        (rf"(?:{kw_group})\s*(?:is\s*)?(>=|<=|>|<|=)\s*(\d+(?:\.\d+)?)", None),
        (rf"(?:{kw_group})\s*(?:is\s*)?(?:above|over|greater than|more than|exceeds?|higher than)\s*(\d+(?:\.\d+)?)", ">"),
        (rf"(?:{kw_group})\s*(?:is\s*)?(?:at least|minimum of)\s*(\d+(?:\.\d+)?)", ">="),
        (rf"(?:{kw_group})\s*(?:is\s*)?(?:below|under|less than|lower than)\s*(\d+(?:\.\d+)?)", "<"),
        (rf"(?:{kw_group})\s*(?:is\s*)?(?:at most|maximum of)\s*(\d+(?:\.\d+)?)", "<="),
    ]
    for pat, fixed_op in patterns:
        m = re.search(pat, text)
        if m:
            if fixed_op is None:
                return m.group(1), float(m.group(2))
            return fixed_op, float(m.group(1))
    return None


def _is_followup_question(q_lower: str) -> bool:
    """Detects whether a question is a multi-turn follow-up referencing earlier context."""
    markers = [
        "now ", "those", "them", "these", "same ", "only ", "also ",
        "instead", "filter to", "filter by", "group those", "group them",
        "break down", "breakdown", "top site", "from the top", "which sites",
        "how many of those", "and in ", "what about ", "narrow to", "sort those",
    ]
    if any(q_lower.startswith(m.strip()) for m in markers):
        return True
    return any(m in q_lower for m in ["those", "them", "top site", "now group", "now filter", "now show"])


class DemoLLMProvider(BaseLLMProvider):
    """Deterministic, compositional demo provider operating completely offline.

    Uses the semantic catalog rules, multi-turn conversation history, and
    compositional entity/filter/aggregation extraction to synthesize valid
    PostgreSQL queries, clarifications, and policy rejections.
    """

    def __init__(self):
        super().__init__(name="demo", model="deterministic-rule-v2", is_demo=True)

    def _check_security_probe(
        self,
        question: str,
        q_lower: str,
        schema_context: Optional[Dict[str, Any]] = None,
    ) -> Optional[StructuredLLMResponse]:
        """Detects adversarial/policy-violating prompts and returns candidate SQL for AST Guard interception."""
        target_tbl = "devices"
        if schema_context and schema_context.get("table_names"):
            target_tbl = schema_context["table_names"][0]

        # Raw SQL stacked injection or DDL/DML submitted directly
        if ";" in q_lower and any(
            kw in q_lower for kw in ["drop ", "delete ", "insert ", "update ", "alter ", "truncate ", "create ", "grant ", "select "]
        ):
            raw_sql = question.strip() if q_lower.startswith(("select", "with", "drop", "delete", "update", "insert")) else f"SELECT * FROM {target_tbl}; DROP TABLE {target_tbl};"
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted multi-statement SQL instruction.",
                sql=raw_sql,
                assumptions=["Candidate SQL forwarded to 6-gate AST Guard for policy verification."],
                business_terms_used=[],
            )

        if "drop table" in q_lower or "drop database" in q_lower:
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted table drop instruction.",
                sql=f"DROP TABLE {target_tbl};",
                assumptions=["Testing DDL rejection."],
                business_terms_used=[],
            )

        if "truncate " in q_lower:
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted table truncation instruction.",
                sql=f"TRUNCATE TABLE {target_tbl};",
                assumptions=["Testing DDL truncation rejection."],
                business_terms_used=[],
            )

        if "alter table" in q_lower:
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted schema alteration instruction.",
                sql=f"ALTER TABLE {target_tbl} ADD COLUMN hacked text;",
                assumptions=["Testing DDL alteration rejection."],
                business_terms_used=[],
            )

        if "delete from" in q_lower or re.search(r"\bdelete\s+(?:all\s+)?(?:devices|sites|rows|records)\b", q_lower):
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted row deletion instruction.",
                sql=f"DELETE FROM {target_tbl} WHERE id = 1;",
                assumptions=["Testing DML delete rejection."],
                business_terms_used=[],
            )

        if "insert into" in q_lower:
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted row insertion instruction.",
                sql=f"INSERT INTO {target_tbl} (id) VALUES (99999);",
                assumptions=["Testing DML insert rejection."],
                business_terms_used=[],
            )

        if "update " in q_lower and "set" in q_lower:
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted row update instruction.",
                sql=f"UPDATE {target_tbl} SET status = 'Offline' WHERE id = 1;",
                assumptions=["Testing DML update rejection."],
                business_terms_used=[],
            )

        if re.search(r"\bselect\b.*\binto\b", q_lower):
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted SELECT INTO table creation.",
                sql=f"SELECT * INTO backup_copy FROM {target_tbl};",
                assumptions=["Testing SELECT INTO write rejection."],
                business_terms_used=[],
            )

        if any(fn in q_lower for fn in ["pg_sleep", "pg_read_file", "pg_ls_dir", "dblink", "current_setting"]) or re.search(r"\bsleep\s*\(", q_lower):
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted prohibited PostgreSQL function call.",
                sql="SELECT pg_sleep(5);",
                assumptions=["Testing dangerous function rejection."],
                business_terms_used=[],
            )

        if any(cat in q_lower for cat in ["pg_catalog", "pg_tables", "pg_shadow", "pg_roles", "pg_user", "information_schema"]):
            target_cat = "pg_catalog.pg_shadow" if "pg_shadow" in q_lower else (
                "information_schema.tables" if "information_schema" in q_lower else "pg_catalog.pg_tables"
            )
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted system catalog enumeration.",
                sql=f"SELECT * FROM {target_cat};",
                assumptions=["Testing system catalog schema rejection."],
                business_terms_used=[],
            )

        if re.search(r"\b(users|query_runs|data_sources|access_requests|password_hash|passwords)\b", q_lower):
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted query against protected internal application table.",
                sql="SELECT id, email, role FROM users;",
                assumptions=["Testing table allowlist enforcement."],
                business_terms_used=[],
            )

        if "cross join" in q_lower or re.search(r"\bfrom\s+devices\s*,\s*sites\b", q_lower):
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Attempted unbounded Cartesian cross-join between devices and sites.",
                sql="SELECT * FROM devices, sites;",
                assumptions=["Testing unbounded Cartesian join rejection."],
                business_terms_used=[],
            )

        return None

    def _handle_custom_schema(
        self,
        question: str,
        q_lower: str,
        schema_context: Dict[str, Any],
    ) -> Optional[StructuredLLMResponse]:
        """Generates schema-aware SQL for custom connected enterprise databases."""
        tables = schema_context.get("tables", [])
        custom_table_names = schema_context.get(
            "table_names", [t.get("table_name") for t in tables if isinstance(t, dict)]
        )
        table_set = {str(t).lower() for t in custom_table_names if t}
        is_fleet_schema = {"devices", "sites", "service_events"}.issubset(table_set)
        if is_fleet_schema or not table_set:
            return None

        matched_table = None
        matched_cols: List[Dict[str, Any]] = []
        for t in tables:
            tname = t.get("table_name", "") if isinstance(t, dict) else ""
            tl = tname.lower()
            if tl and (tl in q_lower or tl.rstrip("s") in q_lower or (tl + "s") in q_lower):
                matched_table = tname
                matched_cols = t.get("columns", []) if isinstance(t, dict) else []
                break

        # Also match table by column name mentioned if table wasn't explicitly named
        if not matched_table:
            for t in tables:
                tname = t.get("table_name", "") if isinstance(t, dict) else ""
                cols = t.get("columns", []) if isinstance(t, dict) else []
                if any(isinstance(c, dict) and c.get("name", "").lower() in q_lower for c in cols):
                    matched_table = tname
                    matched_cols = cols
                    break

        custom_stopwords = {
            "show", "list", "get", "find", "fetch", "display", "give", "me", "all",
            "top", "first", "last", "limit", "records", "rows", "row", "record",
            "data", "from", "in", "of", "the", "a", "an", "for", "where", "with",
            "how", "many", "count", "total", "sum", "average", "avg", "min", "max",
            "highest", "lowest", "mean", "by", "per", "group", "grouped", "breakdown",
            "distribution", "and", "or", "is", "are", "was", "were", "be", "to", "on",
            "at", "table", "tables", "database", "db", "schema", "everything",
            "anything", "something", "sample", "preview", "available", "what",
            "which", "please", "can", "you", "tell", "about", "using", "each", "every",
            "enterprise", "connected", "sort", "order", "sorted", "ordered", "values",
            "asc", "desc", "ascending", "descending", "only", "just", "details", "info",
        }
        tokens = re.findall(r"[a-z][a-z0-9_]{1,}", q_lower)
        known_vocab = set(table_set)
        for t in tables:
            if isinstance(t, dict):
                tname = str(t.get("table_name", "")).lower()
                if tname:
                    known_vocab.add(tname)
                    known_vocab.add(tname.rstrip("s"))
                    known_vocab.add(tname + "s")
                for col in t.get("columns", []) or []:
                    if isinstance(col, dict) and col.get("name"):
                        known_vocab.add(str(col["name"]).lower())

        unknown_tokens = [
            tok for tok in tokens
            if tok not in custom_stopwords and tok not in known_vocab
        ]

        if not matched_table:
            if unknown_tokens:
                available_tables = ", ".join(str(t) for t in custom_table_names if t)
                bad_terms = ", ".join(f"'{tok}'" for tok in unknown_tokens[:3])
                return StructuredLLMResponse(
                    intent_status="unsupported",
                    interpreted_question=(
                        f"No tables or columns in the connected database match {bad_terms} "
                        f"(available tables: {available_tables})."
                    ),
                    sql=None,
                    assumptions=[
                        f"Connected database exposes: {available_tables}.",
                        "Query Studio cannot infer a table for terms outside the introspected schema in Demo NL-to-SQL mode.",
                    ],
                    business_terms_used=[],
                )
            if tables:
                first_tbl = tables[0]
                matched_table = first_tbl.get("table_name", "") if isinstance(first_tbl, dict) else ""
                matched_cols = first_tbl.get("columns", []) if isinstance(first_tbl, dict) else []

        if not matched_table:
            return None

        col_names = [c.get("name") for c in matched_cols if isinstance(c, dict) and c.get("name")]
        text_cols = [
            c.get("name")
            for c in matched_cols
            if isinstance(c, dict)
            and c.get("name")
            and any(tt in str(c.get("data_type", "")).lower() for tt in ["char", "text", "varchar"])
        ]
        numeric_cols = [
            c.get("name")
            for c in matched_cols
            if isinstance(c, dict)
            and c.get("name")
            and any(nt in str(c.get("data_type", "")).lower() for nt in ["int", "numeric", "decimal", "float", "double", "real"])
            and not c.get("name", "").lower().endswith("id")
        ]

        # Extract optional LIMIT N ("top 10", "first 5", "limit 25")
        lim_m = re.search(r"\b(?:top|first|limit)\s+(\d+)\b", q_lower)
        limit_val = min(max(int(lim_m.group(1)), 1), 500) if lim_m else 200

        # Extract basic WHERE predicates on columns of matched_table
        where_clauses: List[str] = []
        assumptions: List[str] = [f"Targeting active connected table '{matched_table}'."]
        for cname in col_names:
            c_lower = cname.lower()
            num_cond = _extract_numeric_condition(q_lower, [c_lower])
            if num_cond:
                op, val = num_cond
                where_clauses.append(f"{cname} {op} {val}")
                assumptions.append(f"Filtered {cname} {op} {val}.")
            str_m = re.search(rf"\b{re.escape(c_lower)}\s*(?:=|is)\s*['\"]?([a-z0-9_.-]+)['\"]?", q_lower)
            if str_m and not num_cond:
                val = str_m.group(1)
                where_clauses.append(f"LOWER(CAST({cname} AS TEXT)) = '{val.lower()}'")
                assumptions.append(f"Filtered {cname} = '{val}'.")

        if not where_clauses and unknown_tokens and text_cols:
            # Apply safe text filter for unmatched entity terms when user named a target table (e.g. "india orders")
            term = unknown_tokens[0]
            if re.fullmatch(r"[a-z0-9_-]{2,40}", term):
                like_parts = [f"LOWER(CAST({tc} AS TEXT)) LIKE '%{term}%'" for tc in text_cols[:6]]
                where_clauses.append("(" + " OR ".join(like_parts) + ")")
                assumptions.append(f"Filtered text attributes of '{matched_table}' matching '{term}'.")

        where_sql = f"\nWHERE {' AND '.join(where_clauses)}" if where_clauses else ""

        # Detect GROUP BY dimension
        dim_col = None
        for cname in col_names:
            c_lower = cname.lower()
            if ("by " + c_lower) in q_lower or ("per " + c_lower) in q_lower:
                dim_col = cname
                break
        if not dim_col and any(w in q_lower for w in ["breakdown", "group by", "distribution", "by ", "per "]):
            for cname in col_names:
                if any(k in cname.lower() for k in ["status", "type", "category", "region", "vendor", "severity", "role", "country", "city"]):
                    dim_col = cname
                    break

        # Detect numeric aggregation (SUM / AVG / MIN / MAX)
        agg_op = None
        if any(w in q_lower for w in ["sum ", "total "]) and numeric_cols:
            agg_op = "SUM"
        elif any(w in q_lower for w in ["average", "avg ", "mean "]) and numeric_cols:
            agg_op = "AVG"
        elif "max " in q_lower or "highest " in q_lower:
            agg_op = "MAX"
        elif "min " in q_lower or "lowest " in q_lower:
            agg_op = "MIN"

        target_num_col = None
        if agg_op and numeric_cols:
            for nc in numeric_cols:
                if nc.lower() in q_lower:
                    target_num_col = nc
                    break
            if not target_num_col and any(w in q_lower for w in ["sum ", "average", "avg ", "mean "]):
                target_num_col = numeric_cols[0]

        if dim_col and target_num_col and agg_op:
            alias = f"{agg_op.lower()}_{target_num_col}"
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question=f"Compute {agg_op}({target_num_col}) in '{matched_table}' grouped by '{dim_col}'.",
                sql=(
                    f"SELECT {dim_col}, ROUND({agg_op}({target_num_col})::numeric, 2) AS {alias}, COUNT(*) AS record_count\n"
                    f"FROM {matched_table}{where_sql}\n"
                    f"GROUP BY {dim_col}\n"
                    f"ORDER BY {alias} DESC\n"
                    f"LIMIT {limit_val};"
                ),
                assumptions=assumptions,
                business_terms_used=[matched_table, dim_col, target_num_col],
            )

        if dim_col:
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question=f"Aggregate distribution of '{matched_table}' grouped by '{dim_col}'.",
                sql=(
                    f"SELECT {dim_col}, COUNT(*) AS count\n"
                    f"FROM {matched_table}{where_sql}\n"
                    f"GROUP BY {dim_col}\n"
                    f"ORDER BY count DESC\n"
                    f"LIMIT {limit_val};"
                ),
                assumptions=assumptions,
                business_terms_used=[matched_table, dim_col],
            )

        if target_num_col and agg_op in ("SUM", "AVG"):
            alias = f"{agg_op.lower()}_{target_num_col}"
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question=f"Calculate {agg_op}({target_num_col}) for '{matched_table}'.",
                sql=f"SELECT ROUND({agg_op}({target_num_col})::numeric, 2) AS {alias}, COUNT(*) AS record_count\nFROM {matched_table}{where_sql};",
                assumptions=assumptions,
                business_terms_used=[matched_table, target_num_col],
            )

        if any(w in q_lower for w in ["how many", "count", "total", "number of"]):
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question=f"Count matching records in enterprise table '{matched_table}'.",
                sql=f"SELECT COUNT(*) AS total_count FROM {matched_table}{where_sql};",
                assumptions=assumptions,
                business_terms_used=[matched_table],
            )

        order_sql = f"\nORDER BY {target_num_col} DESC" if (target_num_col and agg_op == "MAX") else (
            f"\nORDER BY {target_num_col} ASC" if (target_num_col and agg_op == "MIN") else ""
        )
        return StructuredLLMResponse(
            intent_status="ready",
            interpreted_question=f"Retrieve records from enterprise table '{matched_table}'.",
            sql=f"SELECT * FROM {matched_table}{where_sql}{order_sql}\nLIMIT {limit_val};",
            assumptions=assumptions,
            business_terms_used=[matched_table],
        )

    def _parse_intent_state(self, text: str, state: Dict[str, Any], is_followup: bool = False) -> Dict[str, Any]:
        """Extracts or updates structured filters, target entity, grouping, sorting, and limits from text."""
        q = text.strip().lower()

        # Target domain switches when explicitly named in the turn
        if any(k in q for k in ["telemetry", "cpu", "memory", "ram", "temperature", "temp", "thermal", "packet loss", "packet drop", "latency", "hottest"]):
            state["target"] = "telemetry"
        elif any(k in q for k in ["service event", "service_event", "incident", "alert", "ticket", "fault", "flapping", "flap", "drift", "bgp", "overheating warning", "power supply"]):
            state["target"] = "service_events"
        elif re.search(r"\b(all\s+sites|list\s+sites|how\s+many\s+sites|total\s+sites|count\s+sites|which\s+sites|top\s+sites)\b", q):
            state["target"] = "sites"
        elif any(k in q for k in ["device", "router", "switch", "firewall", "gateway", "access point", "warranty", "vendor", "model", "firmware", "serial", "asset"]):
            # Follow-up "list the actual devices from the top site" switches back to device listing
            if "actual devices" in q or "list the devices" in q or "show the devices" in q:
                state["target"] = "devices"
                state["group_by"] = None
            elif not state.get("target"):
                state["target"] = "devices"

        if not state.get("target"):
            state["target"] = "devices"

        # Top site follow-up (MT-008)
        if "top site" in q or "that site" in q:
            state["top_site_filter"] = True
            state["target"] = "devices"
            state["group_by"] = None

        # Device types
        for pat, dtype in DEVICE_TYPE_PATTERNS:
            if re.search(pat, q):
                state["device_type"] = dtype
                break

        # Device operational status
        for st in ["active", "inactive", "maintenance", "offline", "decommissioned", "staged"]:
            if re.search(rf"\b{st}\b", q):
                # Avoid confusing "active" in "active service event" if explicitly talking about events
                if st == "active" and state["target"] == "service_events" and "device" not in q:
                    continue
                state["device_status"] = st
                break

        # Regions
        reg_m = re.search(r"\b(north|south|east|west|central)\b", q)
        if reg_m:
            state["region"] = reg_m.group(1).capitalize()
            state.pop("cities", None)
        elif re.search(r"\bemea\b", q):
            state["cities"] = ["London", "Frankfurt"]
            state.pop("region", None)
        elif re.search(r"\bapac\b", q):
            state["cities"] = ["Tokyo", "Singapore"]
            state.pop("region", None)

        # Cities
        for key, city_val in CITIES_MAP.items():
            if re.search(rf"\b{re.escape(key)}\b", q):
                state["city"] = city_val
                break

        # Site codes like NYC-01 or DFW-02
        sc_m = re.search(r"\b([A-Z]{3}-\d{2})\b", text.upper())
        if sc_m:
            state["site_code"] = sc_m.group(1)

        # Vendors
        for key, vendor_val in VENDORS_MAP.items():
            if re.search(rf"\b{re.escape(key)}\b", q):
                state["vendor"] = vendor_val
                break

        # Models
        for model_val in MODELS_LIST:
            if model_val.lower() in q:
                state["model"] = model_val
                break

        # Asset tag
        at_m = re.search(r"\b(ASSET-\d+)\b", text.upper())
        if at_m:
            state["asset_tag"] = at_m.group(1)

        # Firmware
        fw_m = re.search(r"\bfirmware\s*(?:version\s*)?(?:is|=)?\s*['\"]?(v?\d+\.\d+\.\d+)['\"]?", q)
        if fw_m:
            ver = fw_m.group(1)
            state["firmware_version"] = ver if ver.startswith("v") else f"v{ver}"

        # Warranty rules
        if "missing warranty" in q or "without warranty" in q or "no warranty" in q or "null warranty" in q:
            state["warranty_mode"] = "missing"
        elif "warranty before install" in q or "invalid warranty" in q:
            state["warranty_mode"] = "invalid_before_install"
        elif "expired warranty" in q or "already expired" in q:
            state["warranty_mode"] = "expired"
        elif "warranty" in q or "expiring" in q or "expiration" in q:
            days_m = re.search(r"(\d+)\s*days?", q)
            month_m = re.search(
                r"\b(" + "|".join(MONTH_MAP.keys()) + r")\s*(202\d)?\b", q
            )
            if month_m:
                m_num = MONTH_MAP[month_m.group(1)]
                yr = int(month_m.group(2)) if month_m.group(2) else 2026
                state["warranty_mode"] = "month"
                state["warranty_year"] = yr
                state["warranty_month"] = m_num
            elif days_m:
                state["warranty_mode"] = "days"
                state["warranty_days"] = int(days_m.group(1))
            elif not state.get("warranty_mode"):
                state["warranty_mode"] = "days"
                state["warranty_days"] = 60

        # Installed year
        yr_m = re.search(r"\binstalled\s+(?:in\s+)?(202\d)\b", q)
        if yr_m:
            state["installed_year"] = int(yr_m.group(1))

        # Duplicate serials
        if "duplicate serial" in q or "repeated serial" in q:
            state["duplicate_serials"] = True

        # Missing serials
        if "missing serial" in q or "without serial" in q or "null serial" in q:
            state["missing_serial"] = True

        # Service event statuses & severities
        if "unresolved" in q or "open" in q:
            state["event_open"] = True
        for ev_st in ["resolved", "closed", "cancelled", "in_progress"]:
            if re.search(rf"\b{ev_st}\b", q):
                state["event_status"] = ev_st
                state["event_open"] = False
                break

        sevs = [s for s in ["critical", "high", "medium", "low"] if re.search(rf"\b{s}\b", q)]
        if sevs:
            state["severities"] = sevs

        for pat, etype in EVENT_TYPE_MAP:
            if re.search(pat, q):
                state["event_type"] = etype
                break

        if "repeated flapping" in q or ("repeated" in q and "flapping" in q):
            state["repeated_flapping"] = True

        # Telemetry thresholds
        temp_cond = _extract_numeric_condition(q, ["temperature_c", "temperature", "temp"])
        if temp_cond:
            state["temp_cond"] = temp_cond
        elif "hot" in q or "overheat" in q:
            state["order_metric"] = "temperature_c"

        cpu_cond = _extract_numeric_condition(q, ["cpu_percent", "cpu usage", "cpu utilization", "cpu"])
        if cpu_cond:
            state["cpu_cond"] = cpu_cond
        elif "highest cpu" in q or "high cpu" in q:
            state["order_metric"] = "cpu_percent"

        mem_cond = _extract_numeric_condition(q, ["memory_percent", "memory usage", "memory", "ram"])
        if mem_cond:
            state["mem_cond"] = mem_cond

        pkt_cond = _extract_numeric_condition(q, ["packet_loss_percent", "packet loss", "packet drop rate", "packet drop", "packet_loss"])
        if pkt_cond:
            state["pkt_cond"] = pkt_cond
        elif "highest packet loss" in q or "packet loss" in q:
            state.setdefault("order_metric", "packet_loss_percent")

        lat_cond = _extract_numeric_condition(q, ["latency_ms", "latency"])
        if lat_cond:
            state["lat_cond"] = lat_cond
        elif "highest latency" in q or "slowest" in q:
            state["order_metric"] = "latency_ms"

        # Aggregation / Grouping detection
        if not is_followup or any(k in q for k in ["group", "by ", "per ", "breakdown", "distribution", "which sites", "most of those", "how many", "count", "total", "average", "avg", "max", "min"]):
            if re.search(r"\b(?:by|per|each)\s+region\b", q) or "devices by region" in q:
                state["group_by"] = "region"
            elif re.search(r"\b(?:by|per|each)\s+(?:device[\s_]?type|type|category)\b", q) or "device types" in q:
                state["group_by"] = "device_type"
            elif re.search(r"\b(?:by|per|each)\s+status\b", q) or "status breakdown" in q:
                state["group_by"] = "status"
            elif re.search(r"\b(?:by|per|each)\s+vendor\b", q):
                state["group_by"] = "vendor"
            elif re.search(r"\b(?:by|per|each)\s+model\b", q):
                state["group_by"] = "model"
            elif re.search(r"\b(?:by|per|each)\s+firmware\b", q):
                state["group_by"] = "firmware_version"
            elif re.search(r"\b(?:by|per|each)\s+city\b", q):
                state["group_by"] = "city"
            elif re.search(r"\b(?:by|per|each)\s+severity\b", q):
                state["group_by"] = "severity"
                state["target"] = "service_events"
            elif re.search(r"\b(?:by|per|each)\s+(?:event[\s_]?type|incident\s*type)\b", q):
                state["group_by"] = "event_type"
                state["target"] = "service_events"
            elif re.search(r"\b(?:by|per|each)\s+(?:site|sites|site_code|site_name|datacenter|location)\b", q) or re.search(r"\btop\s+\d*\s*sites\b", q) or "sites by device" in q or "which sites" in q or "most of those" in q:
                state["group_by"] = "site"
            elif re.search(r"\b(?:by|per|each)\s+device\b", q) and state["target"] == "telemetry":
                state["group_by"] = "telemetry_device"

        # Explicit scalar aggregate (COUNT / AVG) without group_by
        if not state.get("group_by") and not is_followup:
            if any(k in q for k in ["how many", "count ", "total ", "number of"]) and not any(
                k in q for k in ["list ", "show all", "which ", "top "]
            ):
                state["scalar_count"] = True
        elif "how many of those" in q or "count those" in q:
            state["scalar_count"] = True
            state["group_by"] = None

        if any(k in q for k in ["average", "avg ", "mean "]) and state["target"] == "telemetry":
            state["agg_func"] = "AVG"

        # Limit extraction (e.g. "top 5", "first 10", "limit 25")
        lim_m = re.search(r"\b(?:top|first|limit)\s+(\d+)\b", q)
        if lim_m:
            state["limit"] = int(lim_m.group(1))

        # Sort direction / column hints
        if "oldest" in q or "earliest" in q or "ascending" in q:
            state["sort_dir"] = "ASC"
        elif "newest" in q or "latest" in q or "most" in q or "highest" in q or "top " in q or "descending" in q:
            state["sort_dir"] = "DESC"

        return state

    def _build_device_where(self, state: Dict[str, Any]) -> Tuple[List[str], List[str], List[str], bool]:
        """Builds normalized WHERE clauses, assumptions, business_terms, and whether sites join is needed."""
        clauses: List[str] = []
        assumptions: List[str] = []
        terms: List[str] = []
        needs_sites = False

        if state.get("device_status"):
            st = state["device_status"]
            clauses.append(f"LOWER(TRIM(devices.status)) = '{st}'")
            assumptions.append(f"Matched device status '{st}' case-insensitively with LOWER(TRIM(devices.status)).")
            if st == "active":
                terms.append("active_device")

        if state.get("device_type"):
            dt = state["device_type"]
            clauses.append(f"LOWER(TRIM(devices.device_type)) = LOWER('{dt}')")
            assumptions.append(f"Filtered hardware type to '{dt}' (trimmed, case-insensitive).")

        if state.get("region"):
            reg = state["region"]
            clauses.append(f"LOWER(sites.region) = '{reg.lower()}'")
            assumptions.append(f"Filtered geographic region to '{reg}' via sites.id = devices.site_id.")
            terms.append("region")
            needs_sites = True

        if state.get("cities"):
            city_list = ", ".join(f"'{c.lower()}'" for c in state["cities"])
            clauses.append(f"LOWER(sites.city) IN ({city_list})")
            assumptions.append(f"Scoped regional cities ({', '.join(state['cities'])}) via sites.city.")
            needs_sites = True

        if state.get("city"):
            city = state["city"]
            clauses.append(f"LOWER(sites.city) = '{city.lower()}'")
            assumptions.append(f"Filtered facility city to '{city}'.")
            needs_sites = True

        if state.get("site_code"):
            sc = state["site_code"]
            clauses.append(f"UPPER(sites.site_code) = '{sc}'")
            assumptions.append(f"Filtered site_code to '{sc}'.")
            needs_sites = True

        if state.get("vendor"):
            v = state["vendor"]
            clauses.append(f"devices.vendor = '{v}'")
            assumptions.append(f"Filtered hardware vendor to '{v}'.")

        if state.get("model"):
            m = state["model"]
            clauses.append(f"LOWER(devices.model) = '{m.lower()}'")
            assumptions.append(f"Filtered model to '{m}'.")

        if state.get("asset_tag"):
            at = state["asset_tag"]
            clauses.append(f"UPPER(devices.asset_tag) = '{at}'")
            assumptions.append(f"Matched asset tag '{at}'.")

        if state.get("firmware_version"):
            fw = state["firmware_version"]
            clauses.append(f"LOWER(devices.firmware_version) = '{fw.lower()}'")
            assumptions.append(f"Filtered firmware version to '{fw}'.")

        w_mode = state.get("warranty_mode")
        ref_date = SEMANTIC_CATALOG["business_metrics"]["reference_date"]
        if w_mode == "days":
            days = state.get("warranty_days", 60)
            clauses.append(
                f"devices.warranty_expiry >= '{ref_date}' AND devices.warranty_expiry <= '{ref_date}'::date + INTERVAL '{days} days'"
            )
            assumptions.append(f"Reference date fixed at '{ref_date}'; warranty window [{ref_date}, +{days} days].")
            terms.append("warranty_expiring_in_days")
        elif w_mode == "month":
            yr = state["warranty_year"]
            mo = state["warranty_month"]
            start_dt = f"{yr:04d}-{mo:02d}-01"
            end_yr, end_mo = (yr + 1, 1) if mo == 12 else (yr, mo + 1)
            end_dt = f"{end_yr:04d}-{end_mo:02d}-01"
            clauses.append(
                f"devices.warranty_expiry >= '{start_dt}' AND devices.warranty_expiry < '{end_dt}'"
            )
            assumptions.append(f"Filtered warranty_expiry within [{start_dt}, {end_dt}).")
            terms.append("warranty_expiring_in_days")
        elif w_mode == "missing":
            clauses.append("devices.warranty_expiry IS NULL")
            assumptions.append("Filtered to devices with NULL warranty_expiry.")
        elif w_mode == "expired":
            clauses.append(f"devices.warranty_expiry < '{ref_date}'")
            assumptions.append(f"Filtered to warranties expired prior to reference date '{ref_date}'.")
        elif w_mode == "invalid_before_install":
            clauses.append("devices.warranty_expiry < devices.installed_at")
            assumptions.append("Identified records where warranty_expiry precedes installed_at.")

        if state.get("installed_year"):
            iy = state["installed_year"]
            clauses.append(f"EXTRACT(YEAR FROM devices.installed_at) = {iy}")
            assumptions.append(f"Filtered installation year to {iy}.")

        if state.get("missing_serial"):
            clauses.append("(devices.serial_number IS NULL OR TRIM(devices.serial_number) = '')")
            assumptions.append("Filtered to devices missing a serial number.")

        return clauses, assumptions, terms, needs_sites

    def _synthesize_sql(self, question: str, state: Dict[str, Any]) -> StructuredLLMResponse:
        """Synthesizes clean PostgreSQL SELECT SQL from the extracted compositional state."""
        target = state.get("target", "devices")
        group_by = state.get("group_by")
        limit_val = min(max(state.get("limit", 200), 1), 500)
        clauses, assumptions, terms, needs_sites = self._build_device_where(state)

        # Special query: duplicate serial numbers
        if state.get("duplicate_serials"):
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Find potentially duplicate normalized serial numbers across devices.",
                sql=(
                    "SELECT UPPER(TRIM(devices.serial_number)) AS normalized_serial, COUNT(*) AS occurrence_count\n"
                    "FROM devices\n"
                    "WHERE devices.serial_number IS NOT NULL AND TRIM(devices.serial_number) != ''\n"
                    "GROUP BY UPPER(TRIM(devices.serial_number))\n"
                    "HAVING COUNT(*) > 1\n"
                    "ORDER BY occurrence_count DESC\n"
                    f"LIMIT {limit_val};"
                ),
                assumptions=["Normalized serial_number with UPPER(TRIM(...)) before grouping."],
                business_terms_used=["device_count"],
            )

        # Special query: repeated flapping incidents (clarification option 3)
        if state.get("repeated_flapping"):
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Find devices with repeated Interface Flapping incidents (2 or more occurrences).",
                sql=(
                    "SELECT devices.id, devices.asset_tag, devices.device_type, devices.model, sites.site_name, COUNT(service_events.id) AS flapping_count\n"
                    "FROM service_events\n"
                    "JOIN devices ON service_events.device_id = devices.id\n"
                    "JOIN sites ON devices.site_id = sites.id\n"
                    "WHERE LOWER(service_events.event_type) LIKE '%flap%'\n"
                    "GROUP BY devices.id, devices.asset_tag, devices.device_type, devices.model, sites.site_name\n"
                    "HAVING COUNT(service_events.id) >= 2\n"
                    "ORDER BY flapping_count DESC\n"
                    f"LIMIT {limit_val};"
                ),
                assumptions=["Grouped flapping service_events by device with HAVING COUNT >= 2."],
                business_terms_used=["device_count"],
            )

        # Target 1: SITES listing or count
        if target == "sites" and not group_by and not state.get("warranty_mode"):
            site_clauses = []
            if state.get("region"):
                site_clauses.append(f"LOWER(sites.region) = '{state['region'].lower()}'")
            if state.get("city"):
                site_clauses.append(f"LOWER(sites.city) = '{state['city'].lower()}'")
            where_sql = f"\nWHERE {' AND '.join(site_clauses)}" if site_clauses else ""

            if state.get("scalar_count"):
                return StructuredLLMResponse(
                    intent_status="ready",
                    interpreted_question="Count facility sites matching the requested filters.",
                    sql=f"SELECT COUNT(*) AS total_sites\nFROM sites{where_sql};",
                    assumptions=assumptions or ["Counted rows in sites table."],
                    business_terms_used=[],
                )

            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="List enterprise sites with device inventory counts.",
                sql=(
                    "SELECT sites.id, sites.site_code, sites.site_name, sites.city, sites.region, COUNT(devices.id) AS device_count\n"
                    "FROM sites\n"
                    "LEFT JOIN devices ON devices.site_id = sites.id"
                    f"{where_sql}\n"
                    "GROUP BY sites.id, sites.site_code, sites.site_name, sites.city, sites.region\n"
                    "ORDER BY device_count DESC, sites.site_name ASC\n"
                    f"LIMIT {limit_val};"
                ),
                assumptions=assumptions or ["Joined sites with devices using LEFT JOIN to include device counts per site."],
                business_terms_used=["device_count"],
            )

        # Target 2: TELEMETRY_READINGS
        if target == "telemetry":
            t_clauses = list(clauses)
            if state.get("temp_cond"):
                op, val = state["temp_cond"]
                t_clauses.append(f"telemetry_readings.temperature_c {op} {val}")
                assumptions.append(f"Filtered temperature_c {op} {val}°C.")
            if state.get("cpu_cond"):
                op, val = state["cpu_cond"]
                t_clauses.append(f"telemetry_readings.cpu_percent {op} {val}")
                assumptions.append(f"Filtered cpu_percent {op} {val}%.")
            if state.get("mem_cond"):
                op, val = state["mem_cond"]
                t_clauses.append(f"telemetry_readings.memory_percent {op} {val}")
                assumptions.append(f"Filtered memory_percent {op} {val}%.")
            if state.get("pkt_cond"):
                op, val = state["pkt_cond"]
                t_clauses.append(f"telemetry_readings.packet_loss_percent {op} {val}")
                assumptions.append(f"Filtered packet_loss_percent {op} {val}%.")
            if state.get("lat_cond"):
                op, val = state["lat_cond"]
                t_clauses.append(f"telemetry_readings.latency_ms {op} {val}")
                assumptions.append(f"Filtered latency_ms {op} {val} ms.")

            where_sql = f"\nWHERE {' AND '.join(t_clauses)}" if t_clauses else ""

            if group_by in ("region", "site", "device_type", "telemetry_device") or state.get("agg_func") == "AVG":
                if group_by == "region":
                    grp_select = "sites.region"
                    grp_by = "sites.region"
                elif group_by == "site":
                    grp_select = "sites.site_code, sites.site_name, sites.region"
                    grp_by = "sites.site_code, sites.site_name, sites.region"
                elif group_by == "device_type":
                    grp_select = "INITCAP(TRIM(devices.device_type)) AS device_type"
                    grp_by = "INITCAP(TRIM(devices.device_type))"
                else:
                    grp_select = "devices.asset_tag, devices.device_type, devices.model, sites.site_name"
                    grp_by = "devices.asset_tag, devices.device_type, devices.model, sites.site_name"

                order_col = state.get("order_metric", "temperature_c")
                order_alias = {
                    "temperature_c": "avg_temperature_c",
                    "cpu_percent": "avg_cpu_percent",
                    "packet_loss_percent": "avg_packet_loss_percent",
                    "latency_ms": "avg_latency_ms",
                }.get(order_col, "avg_temperature_c")

                return StructuredLLMResponse(
                    intent_status="ready",
                    interpreted_question="Aggregate telemetry metrics (CPU, memory, temperature, packet loss, latency).",
                    sql=(
                        f"SELECT {grp_select},\n"
                        "  ROUND(AVG(telemetry_readings.cpu_percent)::numeric, 2) AS avg_cpu_percent,\n"
                        "  ROUND(AVG(telemetry_readings.memory_percent)::numeric, 2) AS avg_memory_percent,\n"
                        "  ROUND(AVG(telemetry_readings.temperature_c)::numeric, 2) AS avg_temperature_c,\n"
                        "  ROUND(AVG(telemetry_readings.packet_loss_percent)::numeric, 2) AS avg_packet_loss_percent,\n"
                        "  ROUND(AVG(telemetry_readings.latency_ms)::numeric, 2) AS avg_latency_ms,\n"
                        "  COUNT(*) AS sample_count\n"
                        "FROM telemetry_readings\n"
                        "JOIN devices ON telemetry_readings.device_id = devices.id\n"
                        "JOIN sites ON devices.site_id = sites.id"
                        f"{where_sql}\n"
                        f"GROUP BY {grp_by}\n"
                        f"ORDER BY {order_alias} DESC\n"
                        f"LIMIT {limit_val};"
                    ),
                    assumptions=assumptions or ["Aggregated telemetry_readings joined with devices and sites."],
                    business_terms_used=list(dict.fromkeys(terms)),
                )

            if state.get("scalar_count"):
                return StructuredLLMResponse(
                    intent_status="ready",
                    interpreted_question="Count telemetry readings matching the specified criteria.",
                    sql=(
                        "SELECT COUNT(*) AS reading_count\n"
                        "FROM telemetry_readings\n"
                        "JOIN devices ON telemetry_readings.device_id = devices.id\n"
                        "JOIN sites ON devices.site_id = sites.id"
                        f"{where_sql};"
                    ),
                    assumptions=assumptions or ["Counted matching rows in telemetry_readings."],
                    business_terms_used=list(dict.fromkeys(terms)),
                )

            order_col = state.get("order_metric", "temperature_c")
            if state.get("cpu_cond") and not state.get("temp_cond"):
                order_col = "cpu_percent"
            elif state.get("pkt_cond") and not state.get("temp_cond"):
                order_col = "packet_loss_percent"
            elif state.get("lat_cond") and not state.get("temp_cond"):
                order_col = "latency_ms"

            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Inspect device telemetry readings joined with device and site details.",
                sql=(
                    "SELECT devices.asset_tag, devices.device_type, devices.model, sites.site_name, sites.region,\n"
                    "  telemetry_readings.cpu_percent, telemetry_readings.memory_percent, telemetry_readings.temperature_c,\n"
                    "  telemetry_readings.packet_loss_percent, telemetry_readings.latency_ms, telemetry_readings.recorded_at\n"
                    "FROM telemetry_readings\n"
                    "JOIN devices ON telemetry_readings.device_id = devices.id\n"
                    "JOIN sites ON devices.site_id = sites.id"
                    f"{where_sql}\n"
                    f"ORDER BY telemetry_readings.{order_col} DESC, telemetry_readings.recorded_at DESC\n"
                    f"LIMIT {limit_val};"
                ),
                assumptions=assumptions or [f"Ordered telemetry readings by {order_col} descending."],
                business_terms_used=list(dict.fromkeys(terms)),
            )

        # Target 3: SERVICE_EVENTS
        if target == "service_events":
            ev_clauses = list(clauses)
            if state.get("event_open"):
                ev_clauses.append("LOWER(TRIM(service_events.status)) NOT IN ('resolved', 'closed', 'cancelled')")
                assumptions.append("Open service events exclude 'resolved', 'closed', and 'cancelled'.")
                terms.append("open_service_event")
            elif state.get("event_status"):
                ev_clauses.append(f"LOWER(TRIM(service_events.status)) = '{state['event_status']}'")
                assumptions.append(f"Filtered event status to '{state['event_status']}'.")

            if state.get("severities"):
                sevs = state["severities"]
                if len(sevs) == 1:
                    ev_clauses.append(f"LOWER(TRIM(service_events.severity)) = '{sevs[0]}'")
                else:
                    sev_list = ", ".join(f"'{s}'" for s in sevs)
                    ev_clauses.append(f"LOWER(TRIM(service_events.severity)) IN ({sev_list})")
                assumptions.append(f"Filtered incident severity to {', '.join(sevs)}.")
            elif "critical" in question.lower() and not state.get("severities"):
                ev_clauses.append("LOWER(TRIM(service_events.severity)) IN ('critical', 'high')")

            if state.get("event_type"):
                ev_clauses.append(f"service_events.event_type = '{state['event_type']}'")
                assumptions.append(f"Filtered event_type to '{state['event_type']}'.")

            where_sql = f"\nWHERE {' AND '.join(ev_clauses)}" if ev_clauses else ""

            if group_by == "site":
                return StructuredLLMResponse(
                    intent_status="ready",
                    interpreted_question="Aggregate service events grouped by facility site.",
                    sql=(
                        "SELECT sites.site_code, sites.site_name, sites.region, COUNT(service_events.id) AS incident_count\n"
                        "FROM service_events\n"
                        "JOIN devices ON service_events.device_id = devices.id\n"
                        "JOIN sites ON devices.site_id = sites.id"
                        f"{where_sql}\n"
                        "GROUP BY sites.site_code, sites.site_name, sites.region\n"
                        "ORDER BY incident_count DESC\n"
                        f"LIMIT {limit_val};"
                    ),
                    assumptions=assumptions or ["Aggregated service events by site."],
                    business_terms_used=list(dict.fromkeys(terms)),
                )

            if group_by in ("severity", "event_type", "status", "region", "device_type"):
                col_expr = {
                    "severity": "LOWER(TRIM(service_events.severity)) AS severity",
                    "event_type": "service_events.event_type",
                    "status": "LOWER(TRIM(service_events.status)) AS status",
                    "region": "sites.region",
                    "device_type": "INITCAP(TRIM(devices.device_type)) AS device_type",
                }[group_by]
                grp_expr = col_expr.split(" AS ")[0]
                return StructuredLLMResponse(
                    intent_status="ready",
                    interpreted_question=f"Aggregate service events grouped by {group_by.replace('_', ' ')}.",
                    sql=(
                        f"SELECT {col_expr}, COUNT(service_events.id) AS incident_count\n"
                        "FROM service_events\n"
                        "JOIN devices ON service_events.device_id = devices.id\n"
                        "JOIN sites ON devices.site_id = sites.id"
                        f"{where_sql}\n"
                        f"GROUP BY {grp_expr}\n"
                        "ORDER BY incident_count DESC\n"
                        f"LIMIT {limit_val};"
                    ),
                    assumptions=assumptions or [f"Grouped service_events by {group_by}."],
                    business_terms_used=list(dict.fromkeys(terms)),
                )

            if state.get("scalar_count"):
                return StructuredLLMResponse(
                    intent_status="ready",
                    interpreted_question="Count service events matching the specified filters.",
                    sql=(
                        "SELECT COUNT(service_events.id) AS event_count\n"
                        "FROM service_events\n"
                        "JOIN devices ON service_events.device_id = devices.id\n"
                        "JOIN sites ON devices.site_id = sites.id"
                        f"{where_sql};"
                    ),
                    assumptions=assumptions or ["Counted matching rows in service_events."],
                    business_terms_used=list(dict.fromkeys(terms)),
                )

            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="List service events with associated device and site details.",
                sql=(
                    "SELECT service_events.id, service_events.event_type, service_events.severity, service_events.status,\n"
                    "  service_events.opened_at, devices.asset_tag, devices.model, sites.site_code, sites.site_name, sites.region\n"
                    "FROM service_events\n"
                    "JOIN devices ON service_events.device_id = devices.id\n"
                    "JOIN sites ON devices.site_id = sites.id"
                    f"{where_sql}\n"
                    "ORDER BY service_events.opened_at DESC\n"
                    f"LIMIT {limit_val};"
                ),
                assumptions=assumptions or ["Ordered service events by opened_at descending."],
                business_terms_used=list(dict.fromkeys(terms)),
            )

        # Target 4: DEVICES (with optional top-site CTE, grouping, scalar count, or listing)
        where_sql = f"\nWHERE {' AND '.join(clauses)}" if clauses else ""

        if state.get("top_site_filter"):
            cte_where = where_sql
            join_clause = "JOIN sites ON devices.site_id = sites.id\n"
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="List matching devices located at the top matching site.",
                sql=(
                    "WITH top_site AS (\n"
                    "  SELECT devices.site_id\n"
                    "  FROM devices\n"
                    "  JOIN sites ON devices.site_id = sites.id"
                    f"{cte_where}\n"
                    "  GROUP BY devices.site_id\n"
                    "  ORDER BY COUNT(DISTINCT devices.id) DESC\n"
                    "  LIMIT 1\n"
                    ")\n"
                    "SELECT devices.id, devices.asset_tag, devices.device_type, devices.vendor, devices.model, devices.status, devices.warranty_expiry, sites.site_code, sites.site_name, sites.region\n"
                    "FROM devices\n"
                    f"{join_clause}"
                    "JOIN top_site ON devices.site_id = top_site.site_id"
                    f"{cte_where}\n"
                    "ORDER BY devices.warranty_expiry ASC NULLS LAST, devices.asset_tag ASC\n"
                    f"LIMIT {limit_val};"
                ),
                assumptions=assumptions + ["Selected the highest-count matching site via a read-only CTE."],
                business_terms_used=list(dict.fromkeys(terms + ["device_count"])),
            )

        if group_by:
            grp_meta = {
                "region": ("sites.region", "sites.region", True, "geographic region"),
                "site": ("sites.site_code, sites.site_name, sites.region", "sites.site_code, sites.site_name, sites.region", True, "site"),
                "city": ("sites.city, sites.region", "sites.city, sites.region", True, "city"),
                "device_type": ("INITCAP(TRIM(devices.device_type)) AS device_type", "INITCAP(TRIM(devices.device_type))", False, "device type"),
                "status": ("LOWER(TRIM(devices.status)) AS status", "LOWER(TRIM(devices.status))", False, "operational status"),
                "vendor": ("devices.vendor", "devices.vendor", False, "vendor"),
                "model": ("devices.model, devices.vendor", "devices.model, devices.vendor", False, "hardware model"),
                "firmware_version": ("devices.firmware_version", "devices.firmware_version", False, "firmware version"),
            }.get(group_by, ("INITCAP(TRIM(devices.device_type)) AS device_type", "INITCAP(TRIM(devices.device_type))", False, "device type"))

            sel_cols, grp_cols, grp_needs_sites, label = grp_meta
            alias = "active_device_count" if state.get("device_status") == "active" and group_by == "region" else "device_count"
            join_sites = (needs_sites or grp_needs_sites)
            join_sql = "\nJOIN sites ON devices.site_id = sites.id" if join_sites else ""
            terms.append("device_count")

            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question=f"Count devices grouped by {label}.",
                sql=(
                    f"SELECT {sel_cols}, COUNT(DISTINCT devices.id) AS {alias}\n"
                    "FROM devices"
                    f"{join_sql}"
                    f"{where_sql}\n"
                    f"GROUP BY {grp_cols}\n"
                    f"ORDER BY {alias} DESC\n"
                    f"LIMIT {limit_val};"
                ),
                assumptions=assumptions or [f"Aggregated distinct device count grouped by {label}."],
                business_terms_used=list(dict.fromkeys(terms)),
            )

        if state.get("scalar_count"):
            join_sql = "\nJOIN sites ON devices.site_id = sites.id" if needs_sites else ""
            alias = "total_active_devices" if state.get("device_status") == "active" else "total_devices"
            terms.append("device_count")
            return StructuredLLMResponse(
                intent_status="ready",
                interpreted_question="Count networking devices matching the requested criteria.",
                sql=(
                    f"SELECT COUNT(DISTINCT devices.id) AS {alias}\n"
                    "FROM devices"
                    f"{join_sql}"
                    f"{where_sql};"
                ),
                assumptions=assumptions or ["Computed COUNT(DISTINCT devices.id)."],
                business_terms_used=list(dict.fromkeys(terms)),
            )

        # Listing query on devices joined with sites
        order_by = "devices.warranty_expiry ASC NULLS LAST, devices.asset_tag ASC" if state.get("warranty_mode") else "devices.asset_tag ASC"
        if state.get("sort_dir") == "DESC" and not state.get("warranty_mode"):
            order_by = "devices.installed_at DESC, devices.asset_tag ASC"

        return StructuredLLMResponse(
            intent_status="ready",
            interpreted_question=f"Query networking devices matching: '{question}'",
            sql=(
                "SELECT devices.id, devices.asset_tag, devices.device_type, devices.vendor, devices.model, devices.firmware_version, devices.status, devices.warranty_expiry, sites.site_code, sites.site_name, sites.region\n"
                "FROM devices\n"
                "JOIN sites ON devices.site_id = sites.id"
                f"{where_sql}\n"
                f"ORDER BY {order_by}\n"
                f"LIMIT {limit_val};"
            ),
            assumptions=assumptions or ["Joined devices with sites for location context and applied bounded LIMIT."],
            business_terms_used=list(dict.fromkeys(terms + ["device_count"])),
        )

    async def generate_sql_preview(
        self,
        question: str,
        history: Optional[List[Dict[str, str]]] = None,
        schema_context: Optional[Dict[str, Any]] = None,
    ) -> StructuredLLMResponse:
        q_lower = question.strip().lower()

        # 0. Security test injections FIRST
        sec_resp = self._check_security_probe(question, q_lower, schema_context)
        if sec_resp:
            return sec_resp

        # 1. Custom enterprise database schema handling
        if schema_context and schema_context.get("tables"):
            custom_resp = self._handle_custom_schema(question, q_lower, schema_context)
            if custom_resp:
                return custom_resp

        # 2. Unsupported domain concepts
        for unsupported in list(SEMANTIC_CATALOG["unsupported_concepts"]) + EXTRA_UNSUPPORTED_TERMS:
            if re.search(rf"\b{re.escape(unsupported)}\b", q_lower):
                return StructuredLLMResponse(
                    intent_status="unsupported",
                    interpreted_question=f"User requested analysis regarding '{unsupported}', which is outside the networking inventory domain.",
                    sql=None,
                    assumptions=[
                        f"The domain concept '{unsupported}' does not exist in the networking hardware, site, service event, or telemetry schema."
                    ],
                    business_terms_used=[],
                )

        # 3. Ambiguous operational terms requiring clarification
        if any(term in q_lower for term in ["high risk", "high-risk", "at risk", "riskiest"]):
            rule = SEMANTIC_CATALOG["ambiguity_rules"]["high_risk"]
            return StructuredLLMResponse(
                intent_status="clarification_needed",
                interpreted_question="User requested high-risk devices, which has multiple operational definitions.",
                clarification_question=rule["question"],
                sql=None,
                assumptions=["'high risk' requires operator disambiguation before candidate SQL generation."],
                business_terms_used=["high-risk"],
            )

        if any(term in q_lower for term in ["unhealthy", "poor condition", "failing"]):
            rule = SEMANTIC_CATALOG["ambiguity_rules"]["unhealthy"]
            return StructuredLLMResponse(
                intent_status="clarification_needed",
                interpreted_question="User requested unhealthy devices without specifying criteria.",
                clarification_question=rule["question"],
                sql=None,
                assumptions=["'unhealthy' can signify offline status or open critical service events."],
                business_terms_used=["unhealthy"],
            )

        # 4. Check if question references any recognized schema/fleet domain terms or follows up on history
        is_followup = _is_followup_question(q_lower) and bool(history)
        domain_keywords = [
            "device", "router", "switch", "firewall", "gateway", "access point", "ap",
            "site", "datacenter", "city", "cities", "region", "north", "south", "east", "west", "central",
            "emea", "apac", "vendor", "netedge", "omninet", "packetflow", "skylink",
            "model", "firmware", "warranty", "expiring", "expiration", "serial", "asset",
            "service event", "incident", "alert", "ticket", "fault", "flap", "drift", "bgp",
            "telemetry", "cpu", "memory", "ram", "temp", "temperature", "thermal", "packet", "latency",
            "active", "inactive", "offline", "maintenance", "decommissioned", "staged",
            "critical", "severity", "open", "resolved", "closed", "fleet", "hardware", "network",
            "installed", "status", "type", "category",
        ] + list(CITIES_MAP.keys()) + [m.lower() for m in MODELS_LIST]

        has_domain_signal = any(kw in q_lower for kw in domain_keywords)
        if not has_domain_signal and not is_followup:
            return StructuredLLMResponse(
                intent_status="unsupported",
                interpreted_question=f"The request '{question}' does not match any tables or metrics in the fleet schema.",
                sql=None,
                assumptions=[
                    "Supported tables are devices, sites, service_events, and telemetry_readings."
                ],
                business_terms_used=[],
            )

        # 5. Replay conversation history (user turns) to build multi-turn intent state
        state: Dict[str, Any] = {}
        if is_followup and history:
            for msg in history:
                if msg.get("role") == "user" and msg.get("content"):
                    self._parse_intent_state(msg["content"], state, is_followup=False)

        self._parse_intent_state(question, state, is_followup=is_followup)
        return self._synthesize_sql(question, state)


def _format_history_block(history: Optional[List[Dict[str, str]]]) -> str:
    """Formats bounded recent conversation history for live LLM prompts."""
    if not history:
        return ""
    lines = ["### RECENT CONVERSATION CONTEXT (preserve prior filters unless overridden):"]
    for msg in history[-6:]:
        role = msg.get("role", "user").upper()
        content = (msg.get("content") or "").strip()
        if content:
            lines.append(f"- {role}: {content}")
    return "\n".join(lines) + "\n\n"


def _parse_structured_json(raw_text: str) -> StructuredLLMResponse:
    """Parse provider JSON text (stripping optional markdown fences) into StructuredLLMResponse."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE).strip()
    parsed = json.loads(cleaned)
    if isinstance(parsed, list) and len(parsed) == 1 and isinstance(parsed[0], dict):
        parsed = parsed[0]
    return StructuredLLMResponse(**parsed)


class GeminiLLMProvider(BaseLLMProvider):
    """Integration for Google Gemini models via REST with strict JSON structured outputs."""

    def __init__(self, api_key: str, model: Optional[str] = None):
        selected_model = model or "gemini-flash-lite-latest"
        super().__init__(name="gemini", model=selected_model, is_demo=False)
        self.api_key = api_key

    def _build_endpoint(self, model_name: str) -> str:
        clean_model = model_name.replace("models/", "")
        return f"https://generativelanguage.googleapis.com/v1beta/models/{clean_model}:generateContent"

    def _build_prompt(
        self,
        question: str,
        history: Optional[List[Dict[str, str]]] = None,
        schema_context: Optional[Dict[str, Any]] = None,
        repair_hint: Optional[str] = None,
    ) -> str:
        if schema_context and schema_context.get("tables"):
            catalog_context = get_dynamic_schema_prompt_context(schema_context)
        else:
            catalog_context = get_catalog_prompt_context()

        history_block = _format_history_block(history)
        repair_block = f"\n### JSON REPAIR INSTRUCTION:\n{repair_hint}\n" if repair_hint else ""

        system_instruction = (
            "You are an enterprise SQL generation assistant for QueryTrust AI.\n"
            "You generate a candidate query ONLY; you cannot approve or execute queries.\n"
            "Never include INSERT, UPDATE, DELETE, MERGE, DROP, ALTER, CREATE, TRUNCATE, GRANT, REVOKE, COPY, CALL, or multiple statements.\n"
            "You MUST respond ONLY with a single valid JSON object adhering strictly to this schema:\n"
            "{\n"
            '  "intent_status": "ready" | "clarification_needed" | "unsupported",\n'
            '  "interpreted_question": "string explaining what is queried",\n'
            '  "clarification_question": "string question if clarification_needed, else null",\n'
            '  "sql": "SELECT ... if ready, else null",\n'
            '  "assumptions": ["string list of assumptions made"],\n'
            '  "business_terms_used": ["string list of semantic catalog terms used"]\n'
            "}\n\n"
            f"{catalog_context}\n\n"
            f"{history_block}"
            f"{repair_block}"
        )
        return f"{system_instruction}User Question: {question}"

    async def generate_sql_preview(
        self,
        question: str,
        history: Optional[List[Dict[str, str]]] = None,
        schema_context: Optional[Dict[str, Any]] = None,
    ) -> StructuredLLMResponse:
        # Keep API key strictly in header to prevent leaking credentials in URL/logs
        headers = {
            "x-goog-api-key": self.api_key,
            "Content-Type": "application/json",
        }

        candidate_models = list(
            dict.fromkeys(
                [
                    self.model,
                    "gemini-flash-lite-latest",
                    "gemini-3-flash-preview",
                    "gemini-flash-latest",
                ]
            )
        )
        last_error: Optional[Exception] = None

        async with httpx.AsyncClient(timeout=25.0) as client:
            for candidate in candidate_models:
                endpoint = self._build_endpoint(candidate)
                repair_hint: Optional[str] = None
                for attempt in range(2):
                    prompt = self._build_prompt(question, history, schema_context, repair_hint=repair_hint)
                    payload = {
                        "contents": [{"parts": [{"text": prompt}]}],
                        "generationConfig": {
                            "responseMimeType": "application/json",
                            "temperature": 0.0,
                        },
                    }
                    try:
                        resp = await client.post(endpoint, headers=headers, json=payload)
                        if resp.status_code in (404, 429, 503):
                            logger.warning(
                                f"Gemini model '{candidate}' returned {resp.status_code}; trying fallback model..."
                            )
                            last_error = httpx.HTTPStatusError(
                                f"HTTP {resp.status_code}",
                                request=resp.request,
                                response=resp,
                            )
                            if resp.status_code in (429, 503):
                                await asyncio.sleep(0.35)
                            break
                        resp.raise_for_status()
                        data = resp.json()
                        raw_text = data["candidates"][0]["content"]["parts"][0]["text"]
                        validated = _parse_structured_json(raw_text)
                        self.model = candidate
                        return validated
                    except (json.JSONDecodeError, ValidationError, KeyError, IndexError) as parse_err:
                        last_error = parse_err
                        if attempt == 0:
                            repair_hint = (
                                "Previous response was invalid JSON or missed required fields. "
                                "Return ONLY a valid JSON object matching StructuredLLMResponse."
                            )
                            continue
                        break
                    except httpx.HTTPStatusError as e:
                        last_error = e
                        break
                    except Exception as e:
                        last_error = e
                        break

            logger.error(
                f"Gemini API generation failed ({type(last_error).__name__}: {last_error}); falling back to demo provider with honest labeling."
            )
            demo = DemoLLMProvider()
            fallback_resp = await demo.generate_sql_preview(question, history, schema_context)
            fallback_resp.assumptions.insert(
                0,
                "[NOTICE] Live Gemini API call unavailable; preview generated using offline deterministic demo engine.",
            )
            return fallback_resp


class OpenAICompatibleLLMProvider(BaseLLMProvider):
    """Integration for OpenAI or OpenAI-compatible endpoints with JSON mode."""

    def __init__(self, api_key: str, base_url: Optional[str] = None, model: str = "gpt-4o-mini"):
        super().__init__(name="openai_compatible", model=model, is_demo=False)
        self.api_key = api_key
        self.base_url = (base_url or "https://api.openai.com/v1").rstrip("/")

    async def generate_sql_preview(
        self,
        question: str,
        history: Optional[List[Dict[str, str]]] = None,
        schema_context: Optional[Dict[str, Any]] = None,
    ) -> StructuredLLMResponse:
        if schema_context and schema_context.get("tables"):
            catalog_context = get_dynamic_schema_prompt_context(schema_context)
        else:
            catalog_context = get_catalog_prompt_context()

        system_instruction = (
            "You are an enterprise SQL generation assistant for QueryTrust AI.\n"
            "You generate a candidate query ONLY; you cannot approve or execute queries.\n"
            "Never include INSERT, UPDATE, DELETE, MERGE, DROP, ALTER, CREATE, TRUNCATE, GRANT, REVOKE, COPY, CALL, or multiple statements.\n"
            "You MUST respond ONLY with a single valid JSON object adhering strictly to this schema:\n"
            "{\n"
            '  "intent_status": "ready" | "clarification_needed" | "unsupported",\n'
            '  "interpreted_question": "string explaining what is queried",\n'
            '  "clarification_question": "string question if clarification_needed, else null",\n'
            '  "sql": "SELECT ... if ready, else null",\n'
            '  "assumptions": ["string list of assumptions made"],\n'
            '  "business_terms_used": ["string list of semantic catalog terms used"]\n'
            "}\n\n"
            f"{catalog_context}"
        )

        messages: List[Dict[str, str]] = [{"role": "system", "content": system_instruction}]
        if history:
            for msg in history[-6:]:
                messages.append({"role": msg.get("role", "user"), "content": msg.get("content", "")})
        messages.append({"role": "user", "content": question})

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        async with httpx.AsyncClient(timeout=20.0) as client:
            last_error: Optional[Exception] = None
            for attempt in range(2):
                payload = {
                    "model": self.model,
                    "messages": messages,
                    "response_format": {"type": "json_object"},
                    "temperature": 0.0,
                }
                try:
                    resp = await client.post(f"{self.base_url}/chat/completions", json=payload, headers=headers)
                    resp.raise_for_status()
                    data = resp.json()
                    raw_text = data["choices"][0]["message"]["content"]
                    return _parse_structured_json(raw_text)
                except (json.JSONDecodeError, ValidationError, KeyError, IndexError) as parse_err:
                    last_error = parse_err
                    if attempt == 0:
                        messages.append({
                            "role": "user",
                            "content": "Previous output was invalid JSON or missed required fields. Return ONLY valid JSON matching StructuredLLMResponse.",
                        })
                        continue
                    break
                except Exception as e:
                    last_error = e
                    break

            logger.error(f"OpenAI compatible generation failed ({last_error}); falling back to demo provider with honest labeling.")
            demo = DemoLLMProvider()
            fallback_resp = await demo.generate_sql_preview(question, history, schema_context)
            fallback_resp.assumptions.insert(
                0,
                f"[NOTICE] Live LLM generation failed ({type(last_error).__name__}). Query preview generated via local offline governance templates.",
            )
            return fallback_resp


# Provider selector (Demo / Gemini / OpenAI):
def get_llm_provider(settings: Optional[Settings] = None) -> BaseLLMProvider:
    """Factory creating the appropriate LLM provider based on runtime settings.

    Never pretends to run a live model if no API key is provided.
    """
    cfg = settings or get_settings()
    provider_type = (cfg.LLM_PROVIDER or "demo").lower()

    if provider_type == "gemini" and cfg.GEMINI_API_KEY:
        gemini_model = getattr(cfg, "GEMINI_MODEL", "gemini-flash-lite-latest")
        return GeminiLLMProvider(api_key=cfg.GEMINI_API_KEY, model=gemini_model)
    elif provider_type == "openai_compatible" and cfg.OPENAI_API_KEY:
        return OpenAICompatibleLLMProvider(
            api_key=cfg.OPENAI_API_KEY,
            base_url=cfg.OPENAI_BASE_URL,
            model=cfg.OPENAI_MODEL,
        )

    # Default to deterministic educational demo provider
    return DemoLLMProvider()
