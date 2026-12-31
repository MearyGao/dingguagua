"""Workflow persistence and compare-and-swap tests."""

from __future__ import annotations

from pathlib import Path

import pytest

from octop.infra.db.migrate import run_migrations
from octop.infra.db.pool import SqlitePool
from octop.infra.db.repos.workflows import WorkflowRepo


@pytest.fixture
def repo(tmp_path: Path) -> WorkflowRepo:
    db = SqlitePool(tmp_path / "octop.db")
    run_migrations(db)
    return WorkflowRepo(db)


def _definition(repo: WorkflowRepo, workflow_id: str = "wf-1") -> dict:
    return repo.create_definition(
        workflow_id=workflow_id,
        owner_id=7,
        name="Import",
        description="",
        category="business",
        graph={"schema_version": 1, "nodes": [], "edges": []},
    )


def test_definition_revision_publish_and_delete_guards(repo: WorkflowRepo) -> None:
    row = _definition(repo)
    assert row["revision"] == 1
    saved = repo.save_definition(
        row["workflow_id"],
        revision=1,
        name="Import 2",
        description="d",
        category="business",
        graph={"schema_version": 1, "nodes": [{"id": "start"}], "edges": []},
    )
    assert saved["revision"] == 2
    with pytest.raises(ValueError, match="conflict"):
        repo.save_definition(
            row["workflow_id"],
            revision=1,
            name="stale",
            description="",
            category="business",
            graph={},
        )
    version = repo.publish_version(
        version_id="ver-1",
        workflow_id=row["workflow_id"],
        revision=2,
        graph=saved["graph"],
        note="first",
        published_by=7,
        engine_definition_id="def",
        engine_deployment_id="dep",
    )
    assert version["version"] == 1
    assert repo.get_definition(row["workflow_id"])["enabled"] is True
    with pytest.raises(ValueError, match="referenced"):
        repo.delete_definition(row["workflow_id"])


def test_accept_run_request_idempotency_and_context(repo: WorkflowRepo) -> None:
    definition = _definition(repo)
    graph = definition["graph"]
    run, created = repo.accept_run(
        run_id="run-1",
        workflow_id="wf-1",
        initiator_id=7,
        request_id="req-1",
        version=1,
        name="Import",
        graph=graph,
        input={"customer": "C1"},
        is_test=False,
        engine_definition_id="def",
    )
    assert created is True
    assert run["status"] == "queued"
    assert run["context"] == {
        "input": {"customer": "C1"},
        "nodes": {},
        "system": {"run_id": "run-1", "user_id": 7, "document_version": 1},
    }
    replay, created = repo.accept_run(
        run_id="different",
        workflow_id="wf-1",
        initiator_id=7,
        request_id="req-1",
        version=1,
        name="Import",
        graph=graph,
        input={"customer": "C1"},
        is_test=False,
        engine_definition_id="new-engine-id",
    )
    assert created is False
    assert replay["run_id"] == "run-1"
    with pytest.raises(ValueError, match="conflict"):
        repo.accept_run(
            run_id="different",
            workflow_id="wf-1",
            initiator_id=7,
            request_id="req-1",
            version=1,
            name="Import",
            graph=graph,
            input={"customer": "C2"},
            is_test=False,
            engine_definition_id="def",
        )
    assert repo.find_run_request("wf-1", 7, "req-1")["run_id"] == "run-1"


def test_node_attempts_and_run_cas(repo: WorkflowRepo) -> None:
    definition = _definition(repo)
    repo.accept_run(
        run_id="run-1",
        workflow_id="wf-1",
        initiator_id=7,
        request_id="req-1",
        version=1,
        name="Import",
        graph=definition["graph"],
        input={},
        is_test=True,
        engine_definition_id="def",
    )
    assert repo.update_run("run-1", expected_status="queued", status="running") is True
    assert repo.update_run("run-1", expected_status="queued", status="failed") is False
    first = repo.begin_node(
        node_run_id="node-run-1",
        run_id="run-1",
        node_id="agent",
        node_name="Agent",
        job_id="job-1",
        input={"x": 1},
        request_id="request-1",
    )
    replay = repo.begin_node(
        node_run_id="different",
        run_id="run-1",
        node_id="agent",
        node_name="Agent",
        job_id="job-1",
        input={"x": 1},
        request_id="request-1",
    )
    assert replay["node_run_id"] == first["node_run_id"]
    repo.finish_node(first["node_run_id"], status="failed", error="temporary")
    repo.reset_node(first["node_run_id"])
    assert repo.get_node_by_job("job-1")["attempt"] == 2


def test_tasks_claim_decision_replay_and_reconcile(repo: WorkflowRepo) -> None:
    definition = _definition(repo)
    repo.accept_run(
        run_id="run-1",
        workflow_id="wf-1",
        initiator_id=7,
        request_id="req-1",
        version=1,
        name="Import",
        graph=definition["graph"],
        input={},
        is_test=False,
        engine_definition_id="def",
    )
    task = repo.upsert_task(
        task_id="task-1",
        run_id="run-1",
        workflow_id="wf-1",
        workflow_name="Import",
        node_id="approval",
        node_name="Review",
        type="approval",
        assignee_id=None,
        candidate_group_id="ops",
        input={"id": "A"},
        fields=[{"name": "ok"}],
        document_id="doc-1",
        document_version=3,
    )
    assert repo.claim_task(task["task_id"], user_id=9)["claimed_by"] == 9
    with pytest.raises(ValueError, match="conflict"):
        repo.claim_task(task["task_id"], user_id=10)
    staged, new = repo.decide_task(
        task["task_id"],
        user_id=9,
        request_id="decision-1",
        action="approve",
        comment="ok",
        data={"approved": True},
        document_version=3,
    )
    assert new is True and staged["status"] == "completing"
    replay, new = repo.decide_task(
        task["task_id"],
        user_id=9,
        request_id="decision-1",
        action="approve",
        comment="ok",
        data={"approved": True},
        document_version=3,
    )
    assert new is False and replay["task_id"] == task["task_id"]
    with pytest.raises(ValueError, match="conflict"):
        repo.decide_task(
            task["task_id"],
            user_id=9,
            request_id="decision-1",
            action="reject",
            comment="changed",
            data={},
            document_version=3,
        )
    assert len(repo.list_completing_tasks()) == 1
    repo.finish_task(task["task_id"])
    assert repo.get_task(task["task_id"])["status"] == "completed"


def test_events_and_dispatch_lease(repo: WorkflowRepo) -> None:
    _definition(repo)
    repo.add_event(
        event_id="event-1",
        run_id=None,
        workflow_id="wf-1",
        actor_id=7,
        event_type="save",
        message="saved",
        data={"revision": 1},
    )
    repo.add_event(
        event_id="event-1",
        run_id=None,
        workflow_id="wf-1",
        actor_id=7,
        event_type="save",
        message="duplicate",
    )
    assert len(repo.list_events("missing")) == 0
    run, _ = repo.accept_run(
        run_id="run-1",
        workflow_id="wf-1",
        initiator_id=7,
        request_id="req-1",
        version=1,
        name="Import",
        graph={},
        input={},
        is_test=False,
        engine_definition_id="def",
    )
    assert repo.claim_run(run["run_id"], "token") is True
    assert repo.claim_run(run["run_id"], "other") is False
    assert repo.renew_run(run["run_id"], "token") is True
    repo.release_run(run["run_id"], "token")
    assert repo.claim_run(run["run_id"], "other") is True
