"""
SQL AST safety validator powered by SQLGlot.

Enforces:
1. PostgreSQL dialect AST parsing.
2. Exactly one statement.
3. Pure read-only SELECT structure across root, CTEs, and subqueries.
4. Table allowlist enforcement (devices, sites, service_events, telemetry_readings).
5. Schema restriction (blocks pg_catalog, information_schema, etc.).
6. Rejection of DDL, DML, transaction control, COPY, and SELECT INTO.
7. Rejection of dangerous PostgreSQL functions (pg_sleep, file access, admin commands).
8. Result row limit enforcement and clamping (default 200, hard maximum 500).
"""

from typing import List, Set, Optional, Dict, Any
import sqlglot
from sqlglot import exp
from app.core.semantic_catalog import ALLOWED_TABLES

PROHIBITED_COMMANDS = (
    exp.Insert,
    exp.Update,
    exp.Delete,
    exp.Drop,
    exp.Alter,
    exp.Create,
    exp.Command,
    exp.Into,
    exp.Merge,
    exp.Transaction,
    exp.Commit,
    exp.Rollback,
    exp.Grant,
    exp.Revoke,
    exp.Pragma,
)

DANGEROUS_FUNCTIONS: Set[str] = {
    "pg_sleep",
    "pg_sleep_for",
    "pg_sleep_until",
    "pg_read_file",
    "pg_write_file",
    "pg_read_binary_file",
    "pg_ls_dir",
    "system",
    "query_to_xml",
    "table_to_xml",
    "cursor_to_xml",
    "pg_terminate_backend",
    "pg_cancel_backend",
    "pg_backend_pid",
    "dblink",
    "dblink_exec",
    "dblink_connect",
    "set_config",
    "current_setting",
    "inet_client_addr",
    "inet_server_addr",
    "pg_stat_file",
    "version",
    "lo_export",
    "lo_import",
    "lo_unlink",
    "lo_create",
}

DISALLOWED_SCHEMAS: Set[str] = {
    "pg_catalog",
    "information_schema",
    "pg_toast",
}

PROHIBITED_SHADOW_NAMES: Set[str] = {
    "users",
    "data_sources",
    "access_requests",
    "query_runs",
    "chat_sessions",
    "chat_messages",
    "query_feedback",
    "pg_roles",
    "pg_tables",
    "pg_class",
    "pg_user",
    "pg_shadow",
    "pg_database",
}

DEFAULT_LIMIT = 200
MAX_LIMIT = 500

STANDARD_CHECKS = [
    "single_statement",
    "select_only",
    "table_allowlist",
    "schema_isolation",
    "prohibited_functions",
    "row_limit_clamping",
]


class SQLValidationResult:
    def __init__(
        self,
        is_valid: bool,
        violations: Optional[List[str]] = None,
        tables_referenced: Optional[List[str]] = None,
        sanitized_sql: Optional[str] = None,
        warnings: Optional[List[str]] = None,
        checks: Optional[List[str]] = None,
    ):
        self.is_valid = is_valid
        self.violations = violations or []
        self.tables_referenced = tables_referenced or []
        self.sanitized_sql = sanitized_sql
        self.warnings = warnings or []
        self.checks = checks or list(STANDARD_CHECKS)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "is_valid": self.is_valid,
            "violations": self.violations,
            "tables_referenced": self.tables_referenced,
            "sanitized_sql": self.sanitized_sql,
            "warnings": self.warnings,
            "checks": self.checks,
        }


def validate_and_sanitize_sql(
    sql_query: str,
    allowed_tables: Optional[Set[str]] = None,
) -> SQLValidationResult:
    """Parses and validates a candidate SQL query against strict read-only governance rules.

    Fails closed: any parse ambiguity or unexpected node results in validation failure.
    Supports dynamic table allowlists for custom connected databases.
    """
    if not sql_query or not sql_query.strip():
        return SQLValidationResult(
            is_valid=False,
            violations=["Empty SQL query."],
            checks=list(STANDARD_CHECKS),
        )

    target_allowed = set(t.lower() for t in allowed_tables) if allowed_tables else ALLOWED_TABLES

    # 1. Parse using SQLGlot in PostgreSQL dialect
    # [FLOW 3.1 — GATE 1A: Syntax Check] Parse into PostgreSQL AST; any syntax/parse error fails closed immediately.
    try:
        statements = sqlglot.parse(sql_query.strip(), read="postgres")
    except Exception as e:
        return SQLValidationResult(
            is_valid=False,
            violations=[f"Syntax error or unparseable PostgreSQL query: {str(e)}"],
            checks=list(STANDARD_CHECKS),
        )

    # 2. Require exactly one statement
    # [FLOW 3.1 — GATE 1B: Single Statement] Rejects stacked injections like 'SELECT * FROM devices; DROP TABLE sites;'
    if len(statements) != 1:
        return SQLValidationResult(
            is_valid=False,
            violations=[f"Multiple SQL statements detected ({len(statements)} found). Exactly one statement is allowed."],
            checks=list(STANDARD_CHECKS),
        )

    root = statements[0]
    if root is None:
        return SQLValidationResult(
            is_valid=False,
            violations=["Could not construct AST for query."],
            checks=list(STANDARD_CHECKS),
        )

    # 3. Root statement must be a Select or Union expression
    # [FLOW 3.2 — GATE 2A: SELECT-Only Root] Only SELECT or UNION allowed at root; DDL/DML roots fail immediately.
    if not isinstance(root, (exp.Select, exp.Union)):
        return SQLValidationResult(
            is_valid=False,
            violations=[f"Prohibited statement type '{type(root).__name__}'. Only read-only SELECT queries are permitted."],
            checks=list(STANDARD_CHECKS),
        )

    violations: List[str] = []
    warnings: List[str] = []
    tables_found: Set[str] = set()

    # Collect CTE aliases defined in the query and block malicious shadowing of protected tables
    # [FLOW 3.3 — GATE 3A: Anti-CTE Shadowing] Prevents attacks like 'WITH users AS (SELECT 1) SELECT * FROM public.users'
    cte_aliases: Set[str] = set()
    for cte in root.find_all(exp.CTE):
        cte_name = cte.alias_or_name.lower() if cte.alias_or_name else ""
        if cte_name:
            if cte_name in PROHIBITED_SHADOW_NAMES:
                violations.append(
                    f"CTE alias '{cte_name}' is prohibited because it shadows internal protected tables."
                )
            cte_aliases.add(cte_name)

    # 4. AST deep inspection: forbid prohibited commands, side-effects, schemas, functions
    # [FLOW 3.4 — Deep AST Walk] Walks every nested subquery, CTE, function, schema dot-ref, and table node.
    for node in root.walk():
        # Check prohibited statements/commands (GATE 2B: blocks nested INSERT/UPDATE/DELETE/DROP/GRANT/etc.)
        if isinstance(node, PROHIBITED_COMMANDS):
            violations.append(f"Prohibited SQL operation '{type(node).__name__}' found in query AST.")

        # Check for SELECT INTO (writing results to a new table)
        if isinstance(node, exp.Into):
            violations.append("SELECT INTO is prohibited as it causes database writes.")

        # Check CTEs: if WITH clause exists, ensure all subqueries are read-only SELECTs
        if isinstance(node, exp.CTE):
            cte_query = node.this
            if not isinstance(cte_query, (exp.Select, exp.Union)):
                violations.append(f"Prohibited non-SELECT operation inside CTE '{node.alias_or_name}'.")

        # Check schema references on Dot expressions (e.g. pg_catalog.pg_sleep, information_schema.columns)
        # [FLOW 3.5 — GATE 4A: Schema Isolation on Dot Expressions] Blocks system catalog dot-access.
        if isinstance(node, exp.Dot):
            left_part = str(node.this).strip('"\'').lower()
            if left_part in DISALLOWED_SCHEMAS:
                violations.append(f"Access to prohibited schema '{left_part}' is blocked.")

        # Check function calls (including schema-qualified functions)
        # [FLOW 3.6 — GATE 5: Dangerous Function Ban] Strips schema prefix via split('.')[-1] so pg_catalog.pg_sleep is also caught.
        if isinstance(node, (exp.Anonymous, exp.Func)):
            func_name = ""
            if isinstance(node, exp.Anonymous):
                func_name = node.this.lower() if isinstance(node.this, str) else ""
            else:
                func_name = node.key.lower() if hasattr(node, "key") else ""

            bare_name = func_name.split(".")[-1] if func_name else ""
            if bare_name in DANGEROUS_FUNCTIONS or func_name in DANGEROUS_FUNCTIONS:
                violations.append(f"Call to prohibited function '{bare_name}' is blocked.")

        # Check joins: block unbounded Cartesian joins (CROSS JOIN or comma-separated FROM without ON/USING)
        if isinstance(node, exp.Join):
            join_kind = (node.kind or "").upper()
            has_on = node.args.get("on") is not None
            has_using = node.args.get("using") is not None
            if join_kind == "CROSS" or (not has_on and not has_using):
                violations.append(
                    "Unbounded Cartesian or CROSS JOIN without an explicit ON/USING condition is blocked."
                )

        # Check table references
        # [FLOW 3.7 — GATE 3B & 4B: Table Allowlist & Schema Check] Rejects non-public schemas and unapproved tables (e.g., users).
        if isinstance(node, exp.Table):
            table_name = node.name.lower() if node.name else ""
            db_schema = node.db.lower() if node.db else ""

            # Check schema qualification
            if db_schema in DISALLOWED_SCHEMAS:
                violations.append(f"Access to prohibited schema '{db_schema}' is blocked.")
            elif db_schema and db_schema != "public":
                violations.append(f"Access to non-public schema '{db_schema}' is blocked.")

            # In PostgreSQL, schema qualification (e.g. public.users) targets physical tables, NEVER a CTE!
            # A CTE alias can NEVER be schema-qualified.
            is_cte_reference = (not db_schema) and (table_name in cte_aliases)

            if not is_cte_reference and table_name:
                if table_name not in target_allowed:
                    violations.append(
                        f"Table '{table_name}' is not in the approved analytics allowlist ({', '.join(sorted(target_allowed))})."
                    )
                else:
                    tables_found.add(table_name)

    # If any AST violations were detected, fail closed immediately
    if violations:
        return SQLValidationResult(
            is_valid=False,
            violations=violations,
            tables_referenced=sorted(list(tables_found)),
            checks=list(STANDARD_CHECKS),
        )

    # 5. Row limit enforcement / clamping
    # [FLOW 3.8 — GATE 6: Row Limit Clamping] Injects LIMIT 200 if missing/invalid, and caps anything > 500 to prevent runaway queries.
    sanitized_ast = root.copy()
    limit_clause = sanitized_ast.args.get("limit")

    if limit_clause is None:
        sanitized_ast = sanitized_ast.limit(DEFAULT_LIMIT)
        warnings.append(f"No LIMIT specified; automatically applied default LIMIT {DEFAULT_LIMIT}.")
    else:
        try:
            current_limit = int(limit_clause.expression.this)
            if current_limit > MAX_LIMIT:
                sanitized_ast.args["limit"] = exp.Limit(expression=exp.Literal.number(MAX_LIMIT))
                warnings.append(f"Requested LIMIT {current_limit} exceeded ceiling; clamped to {MAX_LIMIT}.")
            elif current_limit <= 0:
                sanitized_ast.args["limit"] = exp.Limit(expression=exp.Literal.number(DEFAULT_LIMIT))
                warnings.append(f"Invalid LIMIT {current_limit}; reset to default {DEFAULT_LIMIT}.")
        except (ValueError, AttributeError, TypeError):
            sanitized_ast.args["limit"] = exp.Limit(expression=exp.Literal.number(DEFAULT_LIMIT))
            warnings.append(f"Unparseable LIMIT expression; reset to default {DEFAULT_LIMIT}.")

    # Generate sanitized SQL output in PostgreSQL dialect
    sanitized_sql = sanitized_ast.sql(dialect="postgres")

    return SQLValidationResult(
        is_valid=True,
        violations=[],
        tables_referenced=sorted(list(tables_found)),
        sanitized_sql=sanitized_sql,
        warnings=warnings,
        checks=list(STANDARD_CHECKS),
    )
