"""Persistence and compare-and-swap updates for workflow projections."""

from __future__ import annotations

import json
from typing import Any

from octop.infra.db.lease import (
    LEASE_SECONDS,
    claim_lease_sql,
    release_lease_sql,
    renew_lease_sql,
    unix_now_sql,
)
from octop.infra.db.pool import DatabasePool
from octop.infra.db.repos._base import now_ts, partial_updates, sql_in_placeholders

type WorkflowRow = dict[str, Any]

LOCAL_ENGINE = "python"

_ACTIVE_RUNS = "('queued', 'running', 'waiting', 'cancelling')"
_RUN_UPDATE_COLUMNS = {
    "status": "status",
    "engine_instance_id": "engine_instance_id",
    "error": "error",
    "current_node_id": "current_node_id",
    "context": "context_json",
    "output": "output_json",
    "finished_at": "finished_at",
    "engine_definition_id": "engine_definition_id",
}
_RUN_LEASE = {
    "table": "workflow_runs",
    "id_column": "run_id",
    "owner_column": "dispatch_lease_owner",
    "token_column": "dispatch_lease_token",
    "until_column": "dispatch_lease_until",
}


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False)


def _row(row: Any) -> WorkflowRow:
    result: WorkflowRow = {}
    for key, value in dict(row).items():
        if key == "id" or key.startswith("dispatch_lease_"):
            continue
        if key.endswith("_json"):
            result[key.removesuffix("_json")] = json.loads(value) if value is not None else None
        elif key in {"enabled", "archived", "is_test", "has_runs"}:
            result[key] = bool(value)
        else:
            result[key] = value
    return result


class WorkflowRepo:
    def __init__(self, db: DatabasePool) -> None:
        self._db = db

    def _get(self, sql: str, params: tuple[Any, ...]) -> WorkflowRow | None:
        with self._db.connect() as conn:
            row = conn.execute(sql, params).fetchone()
        return _row(row) if row is not None else None

    def _list(self, sql: str, params: tuple[Any, ...] = ()) -> list[WorkflowRow]:
        with self._db.connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [_row(row) for row in rows]

    def create_definition(
        self,
        *,
        workflow_id: str,
        owner_id: int,
        name: str,
        description: str,
        category: str,
        graph: dict[str, Any],
    ) -> WorkflowRow:
        ts = now_ts()
        with self._db.transaction() as conn:
            row = conn.execute(
                "INSERT INTO workflow_definitions "
                "(workflow_id, owner_id, name, description, category, graph_json, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (workflow_id) DO NOTHING RETURNING *",
                (workflow_id, owner_id, name, description, category, _json(graph), ts, ts),
            ).fetchone()
            if row is None:
                raise ValueError("conflict")
            return _row(row)

    def get_definition(self, workflow_id: str) -> WorkflowRow | None:
        return self._get("SELECT * FROM workflow_definitions WHERE workflow_id = ?", (workflow_id,))

    def list_definitions(
        self, owner_id: int | None, *, include_archived: bool = False
    ) -> list[WorkflowRow]:
        filters = [] if include_archived else ["archived = 0"]
        params: tuple[Any, ...] = ()
        if owner_id is not None:
            filters.append("owner_id = ?")
            params = (owner_id,)
        where = " WHERE " + " AND ".join(filters) if filters else ""
        return self._list(
            "SELECT d.*, EXISTS (SELECT 1 FROM workflow_runs r WHERE r.workflow_id = d.workflow_id) "
            f"AS has_runs FROM workflow_definitions d{where} ORDER BY updated_at DESC, id DESC",
            params,
        )

    @staticmethod
    def _definition_conflict(conn: Any, workflow_id: str) -> ValueError:
        exists = conn.execute(
            "SELECT 1 FROM workflow_definitions WHERE workflow_id = ?", (workflow_id,)
        ).fetchone()
        return ValueError("conflict" if exists is not None else "not_found")

    def save_definition(
        self,
        workflow_id: str,
        *,
        revision: int,
        name: str,
        description: str,
        category: str,
        graph: dict[str, Any],
    ) -> WorkflowRow:
        with self._db.transaction() as conn:
            row = conn.execute(
                "UPDATE workflow_definitions SET name = ?, description = ?, category = ?, "
                "graph_json = ?, updated_at = ?, revision = revision + 1 "
                "WHERE workflow_id = ? AND revision = ? RETURNING *",
                (name, description, category, _json(graph), now_ts(), workflow_id, revision),
            ).fetchone()
            if row is None:
                raise self._definition_conflict(conn, workflow_id)
            return _row(row)

    def set_definition_state(
        self, workflow_id: str, *, enabled: bool | None = None, archived: bool | None = None
    ) -> WorkflowRow:
        clauses, params = partial_updates(
            [
                ("enabled", int(enabled) if enabled is not None else None),
                ("archived", int(archived) if archived is not None else None),
            ]
        )
        with self._db.transaction() as conn:
            if clauses:
                row = conn.execute(
                    f"UPDATE workflow_definitions SET {', '.join(clauses)}, updated_at = ? "
                    "WHERE workflow_id = ? RETURNING *",
                    (*params, now_ts(), workflow_id),
                ).fetchone()
            else:
                row = conn.execute(
                    "SELECT * FROM workflow_definitions WHERE workflow_id = ?", (workflow_id,)
                ).fetchone()
            if row is None:
                raise ValueError("not_found")
            return _row(row)

    def delete_definition(self, workflow_id: str) -> None:
        with self._db.transaction() as conn:
            # Exclude PostgreSQL run inserts until the child-reference check and delete commit.
            lock = " FOR UPDATE" if self._db.dialect == "postgresql" else ""
            row = conn.execute(
                f"SELECT published_version FROM workflow_definitions WHERE workflow_id = ?{lock}",
                (workflow_id,),
            ).fetchone()
            if row is None:
                raise ValueError("not_found")
            run = conn.execute(
                "SELECT 1 FROM workflow_runs WHERE workflow_id = ? LIMIT 1", (workflow_id,)
            ).fetchone()
            if row["published_version"] or run is not None:
                raise ValueError("referenced")
            conn.execute("DELETE FROM workflow_definitions WHERE workflow_id = ?", (workflow_id,))

    def publish_version(
        self,
        *,
        version_id: str,
        workflow_id: str,
        revision: int,
        graph: dict[str, Any],
        note: str,
        published_by: int,
        engine_definition_id: str,
        engine_deployment_id: str,
    ) -> WorkflowRow:
        ts = now_ts()
        with self._db.transaction() as conn:
            definition = conn.execute(
                "UPDATE workflow_definitions SET revision = revision + 1, "
                "published_version = published_version + 1, enabled = 1, updated_at = ? "
                "WHERE workflow_id = ? AND revision = ? AND archived = 0 RETURNING published_version",
                (ts, workflow_id, revision),
            ).fetchone()
            if definition is None:
                raise self._definition_conflict(conn, workflow_id)
            row = conn.execute(
                "INSERT INTO workflow_versions (version_id, workflow_id, version, graph_json, note, "
                "published_by, engine_definition_id, engine_deployment_id, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING *",
                (
                    version_id,
                    workflow_id,
                    definition["published_version"],
                    _json(graph),
                    note,
                    published_by,
                    engine_definition_id,
                    engine_deployment_id,
                    ts,
                ),
            ).fetchone()
            if row is None:
                raise ValueError("conflict")
            return _row(row)

    def list_versions(self, workflow_id: str) -> list[WorkflowRow]:
        return self._list(
            "SELECT * FROM workflow_versions WHERE workflow_id = ? ORDER BY version DESC",
            (workflow_id,),
        )

    def get_version(self, workflow_id: str, version: int | None = None) -> WorkflowRow | None:
        if version is None:
            return self._get(
                "SELECT * FROM workflow_versions WHERE workflow_id = ? ORDER BY version DESC LIMIT 1",
                (workflow_id,),
            )
        return self._get(
            "SELECT * FROM workflow_versions WHERE workflow_id = ? AND version = ?",
            (workflow_id, version),
        )

    def accept_run(
        self,
        *,
        run_id: str,
        workflow_id: str,
        initiator_id: int,
        request_id: str,
        version: int,
        name: str,
        graph: dict[str, Any],
        input: dict[str, Any],
        is_test: bool,
        engine_definition_id: str,
    ) -> tuple[WorkflowRow, bool]:
        ts = now_ts()
        graph_json = _json(graph)
        input_json = _json(input)
        context = {
            "input": input,
            "nodes": {},
            "system": {"run_id": run_id, "user_id": initiator_id, "document_version": 1},
        }
        with self._db.transaction() as conn:
            # Serialize acceptance with archival, including on PostgreSQL where a
            # key-share lock would allow a concurrent update of the archived flag.
            lock = " FOR SHARE" if self._db.dialect == "postgresql" else ""
            definition = conn.execute(
                f"SELECT archived FROM workflow_definitions WHERE workflow_id = ?{lock}",
                (workflow_id,),
            ).fetchone()
            if definition is None:
                raise ValueError("not_found")
            if definition["archived"]:
                raise ValueError("archived")
            row = conn.execute(
                "INSERT INTO workflow_runs (run_id, workflow_id, initiator_id, request_id, version, "
                "name, graph_json, input_json, context_json, is_test, engine_definition_id, "
                "created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
                "ON CONFLICT DO NOTHING RETURNING *",
                (
                    run_id,
                    workflow_id,
                    initiator_id,
                    request_id,
                    version,
                    name,
                    graph_json,
                    input_json,
                    _json(context),
                    int(is_test),
                    engine_definition_id,
                    ts,
                    ts,
                ),
            ).fetchone()
            if row is not None:
                return _row(row), True
            row = conn.execute(
                "SELECT * FROM workflow_runs WHERE workflow_id = ? AND initiator_id = ? "
                "AND request_id = ?",
                (workflow_id, initiator_id, request_id),
            ).fetchone()
            expected = {
                "version": version,
                "name": name,
                "graph_json": graph_json,
                "input_json": input_json,
                "is_test": int(is_test),
            }
            if row is None or any(row[key] != value for key, value in expected.items()):
                raise ValueError("conflict")
            return _row(row), False

    def find_run_request(
        self, workflow_id: str, initiator_id: int, request_id: str
    ) -> WorkflowRow | None:
        return self._get(
            "SELECT * FROM workflow_runs WHERE workflow_id = ? AND initiator_id = ? "
            "AND request_id = ?",
            (workflow_id, initiator_id, request_id),
        )

    def get_run(self, run_id: str) -> WorkflowRow | None:
        return self._get("SELECT * FROM workflow_runs WHERE run_id = ?", (run_id,))

    def list_runs(
        self,
        initiator_id: int | None,
        *,
        workflow_id: str | None = None,
        status: str | None = None,
        q: str = "",
        limit: int = 50,
        offset: int = 0,
    ) -> list[WorkflowRow]:
        filters: list[str] = []
        params: list[Any] = []
        for column, value in (
            ("initiator_id", initiator_id),
            ("workflow_id", workflow_id),
            ("status", status),
        ):
            if value is not None:
                filters.append(f"{column} = ?")
                params.append(value)
        if q:
            term = q.lower().replace("!", "!!").replace("%", "!%").replace("_", "!_")
            filters.append("(LOWER(name) LIKE ? ESCAPE '!' OR LOWER(run_id) LIKE ? ESCAPE '!')")
            params.extend((f"%{term}%", f"%{term}%"))
        where = " WHERE " + " AND ".join(filters) if filters else ""
        return self._list(
            f"SELECT * FROM workflow_runs{where} ORDER BY id DESC LIMIT ? OFFSET ?",
            (*params, limit, offset),
        )

    def pending_runs(self, *, limit: int = 50) -> list[WorkflowRow]:
        return self._list(
            f"SELECT * FROM workflow_runs WHERE status IN {_ACTIVE_RUNS} "
            "ORDER BY CASE status WHEN 'cancelling' THEN 0 WHEN 'queued' THEN 1 "
            "WHEN 'running' THEN 2 ELSE 3 END, updated_at, id LIMIT ?",
            (limit,),
        )

    def ready_local_runs(self, *, limit: int = 20) -> list[WorkflowRow]:
        now = unix_now_sql(self._db.dialect)
        return self._list(
            "SELECT * FROM workflow_runs r WHERE engine_definition_id = ? "
            f"AND (dispatch_lease_until IS NULL OR dispatch_lease_until < {now}) "
            "AND (status IN ('queued', 'running', 'cancelling') OR (status = 'waiting' "
            "AND EXISTS (SELECT 1 FROM workflow_tasks t WHERE t.run_id = r.run_id "
            "AND t.status = 'completing'))) ORDER BY updated_at, id LIMIT ?",
            (LOCAL_ENGINE, limit),
        )

    def update_run(
        self,
        run_id: str,
        *,
        expected_status: str | None = None,
        lease_token: str | None = None,
        **fields: Any,
    ) -> bool:
        if fields.keys() - _RUN_UPDATE_COLUMNS.keys():
            raise ValueError("conflict")
        clauses = ["updated_at = ?"]
        params: list[Any] = [now_ts()]
        for key, value in fields.items():
            column = _RUN_UPDATE_COLUMNS[key]
            clauses.append(f"{column} = ?")
            params.append(_json(value) if column.endswith("_json") and value is not None else value)
        where = "run_id = ?"
        params.append(run_id)
        if expected_status is not None:
            where += " AND status = ?"
            params.append(expected_status)
        if lease_token is not None:
            now = unix_now_sql(self._db.dialect)
            where += f" AND dispatch_lease_token = ? AND dispatch_lease_until >= {now}"
            params.append(lease_token)
        with self._db.transaction() as conn:
            return bool(
                conn.execute(
                    f"UPDATE workflow_runs SET {', '.join(clauses)} WHERE {where}", params
                ).rowcount
            )

    def begin_node(
        self,
        *,
        node_run_id: str,
        run_id: str,
        node_id: str,
        node_name: str,
        job_id: str,
        input: dict[str, Any],
        request_id: str,
    ) -> WorkflowRow:
        with self._db.transaction() as conn:
            row = conn.execute(
                "INSERT INTO workflow_node_runs (node_run_id, run_id, node_id, node_name, job_id, "
                "input_json, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) "
                "ON CONFLICT DO NOTHING RETURNING *",
                (
                    node_run_id,
                    run_id,
                    node_id,
                    node_name,
                    job_id,
                    _json(input),
                    request_id,
                    now_ts(),
                ),
            ).fetchone()
            if row is None:
                row = conn.execute(
                    "SELECT * FROM workflow_node_runs WHERE job_id = ?", (job_id,)
                ).fetchone()
            if row is None or row["run_id"] != run_id or row["node_id"] != node_id:
                raise ValueError("conflict")
            return _row(row)

    def finish_node(
        self,
        node_run_id: str,
        *,
        status: str,
        output: Any = None,
        error: str | None = None,
        thread_id: str | None = None,
    ) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "UPDATE workflow_node_runs SET status = ?, output_json = ?, error = ?, "
                "thread_id = ?, finished_at = ? WHERE node_run_id = ? AND status = 'running'",
                (
                    status,
                    _json(output) if output is not None else None,
                    error,
                    thread_id,
                    now_ts(),
                    node_run_id,
                ),
            )

    def get_node_by_job(self, job_id: str) -> WorkflowRow | None:
        return self._get("SELECT * FROM workflow_node_runs WHERE job_id = ?", (job_id,))

    def list_node_runs(self, run_id: str) -> list[WorkflowRow]:
        return self._list(
            "SELECT * FROM workflow_node_runs WHERE run_id = ? ORDER BY id", (run_id,)
        )

    def reset_node(self, node_run_id: str) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "UPDATE workflow_node_runs SET status = 'running', attempt = attempt + 1, "
                "error = NULL, output_json = NULL, finished_at = NULL "
                "WHERE node_run_id = ? AND status = 'failed'",
                (node_run_id,),
            )

    def upsert_task(
        self,
        *,
        task_id: str,
        run_id: str,
        workflow_id: str,
        workflow_name: str,
        node_id: str,
        node_name: str,
        type: str,
        assignee_id: int | None,
        candidate_group_id: str | None,
        input: dict[str, Any],
        fields: list[dict[str, Any]],
        document_id: str,
        document_version: int,
    ) -> WorkflowRow:
        with self._db.transaction() as conn:
            row = conn.execute(
                "INSERT INTO workflow_tasks (task_id, run_id, workflow_id, workflow_name, node_id, "
                "node_name, type, assignee_id, candidate_group_id, input_json, fields_json, "
                "document_id, document_version, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
                "ON CONFLICT (task_id) DO UPDATE SET assignee_id = excluded.assignee_id, "
                "candidate_group_id = excluded.candidate_group_id, input_json = excluded.input_json, "
                "fields_json = excluded.fields_json, document_id = excluded.document_id, "
                "document_version = excluded.document_version "
                "WHERE workflow_tasks.status = 'pending' "
                "AND workflow_tasks.run_id = excluded.run_id "
                "AND workflow_tasks.workflow_id = excluded.workflow_id "
                "AND workflow_tasks.node_id = excluded.node_id "
                "AND workflow_tasks.document_version <= excluded.document_version RETURNING *",
                (
                    task_id,
                    run_id,
                    workflow_id,
                    workflow_name,
                    node_id,
                    node_name,
                    type,
                    assignee_id,
                    candidate_group_id,
                    _json(input),
                    _json(fields),
                    document_id,
                    document_version,
                    now_ts(),
                ),
            ).fetchone()
            if row is None:
                row = conn.execute(
                    "SELECT * FROM workflow_tasks WHERE task_id = ?", (task_id,)
                ).fetchone()
            if row is None or (row["run_id"], row["workflow_id"], row["node_id"]) != (
                run_id,
                workflow_id,
                node_id,
            ):
                raise ValueError("conflict")
            return _row(row)

    def get_task(self, task_id: str) -> WorkflowRow | None:
        return self._get("SELECT * FROM workflow_tasks WHERE task_id = ?", (task_id,))

    def list_tasks(
        self,
        *,
        user_id: int | None,
        group_ids: list[str],
        status: str = "pending",
        limit: int = 100,
    ) -> list[WorkflowRow]:
        params: list[Any] = []
        if status == "processed":
            filters = ["status IN ('completed', 'cancelled')"]
            if user_id is not None:
                filters.append("decision_user_id = ?")
                params.append(user_id)
        elif status == "pending":
            filters = ["status IN ('pending', 'completing')"]
            if user_id is not None:
                candidates = "assignee_id = ?"
                params.extend((user_id, user_id, user_id))
                if group_ids:
                    candidates += (
                        " OR (assignee_id IS NULL AND candidate_group_id IN "
                        f"({sql_in_placeholders(len(group_ids))}))"
                    )
                    params.extend(group_ids)
                filters.append(
                    "(decision_user_id = ? OR (status = 'pending' AND (claimed_by = ? OR "
                    f"(claimed_by IS NULL AND ({candidates})))))"
                )
        else:
            raise ValueError("conflict")
        return self._list(
            f"SELECT * FROM workflow_tasks WHERE {' AND '.join(filters)} ORDER BY id DESC LIMIT ?",
            (*params, limit),
        )

    def list_run_tasks(self, run_id: str) -> list[WorkflowRow]:
        return self._list("SELECT * FROM workflow_tasks WHERE run_id = ? ORDER BY id", (run_id,))

    def list_completing_tasks(self, *, limit: int = 50) -> list[WorkflowRow]:
        return self._list(
            "SELECT * FROM workflow_tasks WHERE status = 'completing' ORDER BY id LIMIT ?", (limit,)
        )

    def claim_task(self, task_id: str, *, user_id: int) -> WorkflowRow:
        with self._db.transaction() as conn:
            row = conn.execute(
                "UPDATE workflow_tasks SET claimed_by = ? WHERE task_id = ? "
                "AND status = 'pending' AND claimed_by IS NULL RETURNING *",
                (user_id, task_id),
            ).fetchone()
            if row is None:
                row = conn.execute(
                    "SELECT * FROM workflow_tasks WHERE task_id = ?", (task_id,)
                ).fetchone()
            if row is None:
                raise ValueError("not_found")
            if row["status"] != "pending" or row["claimed_by"] != user_id:
                raise ValueError("conflict")
            return _row(row)

    def decide_task(
        self,
        task_id: str,
        *,
        user_id: int,
        request_id: str,
        action: str,
        comment: str,
        data: dict[str, Any],
        document_version: int,
    ) -> tuple[WorkflowRow, bool]:
        data_json = _json(data)
        with self._db.transaction() as conn:
            row = conn.execute(
                "UPDATE workflow_tasks SET status = 'completing', decision_user_id = ?, "
                "decision_request_id = ?, action = ?, comment = ?, data_json = ? "
                "WHERE task_id = ? AND status = 'pending' AND document_version = ? "
                "AND (claimed_by IS NULL OR claimed_by = ?) RETURNING *",
                (
                    user_id,
                    request_id,
                    action,
                    comment,
                    data_json,
                    task_id,
                    document_version,
                    user_id,
                ),
            ).fetchone()
            if row is not None:
                return _row(row), True
            row = conn.execute(
                "SELECT * FROM workflow_tasks WHERE task_id = ?", (task_id,)
            ).fetchone()
            if row is None:
                raise ValueError("not_found")
            expected = {
                "decision_user_id": user_id,
                "decision_request_id": request_id,
                "action": action,
                "comment": comment,
                "data_json": data_json,
                "document_version": document_version,
            }
            if any(row[key] != value for key, value in expected.items()):
                raise ValueError("conflict")
            return _row(row), False

    def finish_task(self, task_id: str, *, status: str = "completed") -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "UPDATE workflow_tasks SET status = ?, completed_at = ? WHERE task_id = ? "
                "AND status = 'completing'",
                (status, now_ts(), task_id),
            )

    def resume_local_task(
        self, task_id: str, run_id: str, token: str, *, context: WorkflowRow, next_node: str
    ) -> bool:
        now = unix_now_sql(self._db.dialect)
        with self._db.transaction() as conn:
            count = conn.execute(
                "UPDATE workflow_runs SET status = 'queued', current_node_id = ?, context_json = ?, "
                "updated_at = ? WHERE run_id = ? AND status = 'waiting' AND dispatch_lease_token = ? "
                f"AND dispatch_lease_until >= {now}",
                (next_node, _json(context), now_ts(), run_id, token),
            ).rowcount
            if not count:
                return False
            conn.execute(
                "UPDATE workflow_tasks SET status = 'completed', completed_at = ? "
                "WHERE task_id = ? AND run_id = ? AND status = 'completing'",
                (now_ts(), task_id, run_id),
            )
            return True

    def cancel_local_run(self, run_id: str, token: str) -> None:
        now = unix_now_sql(self._db.dialect)
        with self._db.transaction() as conn:
            count = conn.execute(
                "UPDATE workflow_runs SET status = 'cancelled', finished_at = ?, updated_at = ? "
                "WHERE run_id = ? AND status = 'cancelling' AND dispatch_lease_token = ? "
                f"AND dispatch_lease_until >= {now}",
                (now_ts(), now_ts(), run_id, token),
            ).rowcount
            if count:
                conn.execute(
                    "UPDATE workflow_tasks SET status = 'cancelled', completed_at = ? "
                    "WHERE run_id = ? AND status IN ('pending', 'completing')",
                    (now_ts(), run_id),
                )

    def add_event(
        self,
        *,
        event_id: str,
        run_id: str | None,
        workflow_id: str,
        actor_id: int | None,
        event_type: str,
        message: str,
        data: dict[str, Any] | None = None,
    ) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "INSERT INTO workflow_events (event_id, run_id, workflow_id, actor_id, event_type, "
                "message, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) "
                "ON CONFLICT (event_id) DO NOTHING",
                (
                    event_id,
                    run_id,
                    workflow_id,
                    actor_id,
                    event_type,
                    message,
                    _json(data) if data is not None else None,
                    now_ts(),
                ),
            )

    def list_events(self, run_id: str) -> list[WorkflowRow]:
        return self._list("SELECT * FROM workflow_events WHERE run_id = ? ORDER BY id", (run_id,))

    def claim_run(self, run_id: str, token: str) -> bool:
        sql = claim_lease_sql(self._db.dialect, **_RUN_LEASE)
        with self._db.transaction() as conn:
            row = conn.execute(sql, (token, token, LEASE_SECONDS, run_id)).fetchone()
            return row is not None

    def renew_run(self, run_id: str, token: str) -> bool:
        sql = renew_lease_sql(
            self._db.dialect,
            table=_RUN_LEASE["table"],
            id_column=_RUN_LEASE["id_column"],
            token_column=_RUN_LEASE["token_column"],
            until_column=_RUN_LEASE["until_column"],
        )
        with self._db.transaction() as conn:
            return bool(conn.execute(sql, (LEASE_SECONDS, run_id, token)).rowcount)

    def release_run(self, run_id: str, token: str) -> None:
        sql = release_lease_sql(**_RUN_LEASE)
        with self._db.transaction() as conn:
            conn.execute(sql, (run_id, token))
