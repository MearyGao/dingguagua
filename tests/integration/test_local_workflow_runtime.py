"""Exercise the local workflow queue, approval transitions and restart recovery over HTTP."""

import asyncio

from tests.support.app import octop_client
from tests.support.auth import auth_header, bootstrap_admin, create_user, resolve_user_id


async def wait_for_run(client, auth, run_id, status, *, node=None):
    for _ in range(200):
        response = await client.get(f"/api/workflows/runs/{run_id}", headers=auth)
        response.raise_for_status()
        run = response.json()
        if run["status"] == status and (node is None or run["current_node_id"] == node):
            return run
        assert run["status"] != "failed", run
        await asyncio.sleep(0.02)
    raise AssertionError(run)


async def decide(client, auth, task, action, *, comment="", data=None):
    response = await client.post(
        f"/api/workflows/tasks/{task['task_id']}/complete",
        headers=auth,
        json={
            "request_id": f"decision-{task['task_id']}",
            "action": action,
            "comment": comment,
            "data": data or {},
            "document_version": task["document_version"],
        },
    )
    return response


async def test_local_publish_return_revision_and_restart(tmp_octop_home):
    async with octop_client(tmp_octop_home) as (client, _):
        await bootstrap_admin(client, tmp_octop_home)
        auth = await auth_header(client)
        resources = await client.get("/api/workflows/resources", headers=auth)
        resources.raise_for_status()
        assert resources.json()["agents"]
        reviewer_auth = await create_user(client, auth, username="reviewer")
        other_auth = await create_user(client, auth, username="other")
        reviewer = await resolve_user_id(client, auth, "reviewer")
        graph = {
            "nodes": [
                {"id": "start", "type": "start", "name": "Start"},
                {"id": "branch", "type": "condition", "name": "Branch"},
                {
                    "id": "review",
                    "type": "approval",
                    "name": "Review",
                    "config": {
                        "assignee_id": reviewer,
                        "document_id": {"$ref": "input.document_id"},
                    },
                },
                {
                    "id": "revise",
                    "type": "supplement",
                    "name": "Revise",
                    "config": {
                        "assignee_id": reviewer,
                        "mode": "revise",
                        "fields": [{"name": "address", "label": "Address", "required": True}],
                    },
                },
                {
                    "id": "done",
                    "type": "end",
                    "name": "Done",
                    "config": {
                        "result": {
                            "document_id": {"$ref": "system.document_id"},
                            "version": {"$ref": "system.document_version"},
                        }
                    },
                },
                {
                    "id": "rejected",
                    "type": "end",
                    "name": "Rejected",
                    "config": {"outcome": "rejected"},
                },
            ],
            "edges": [
                {"id": "s", "source": "start", "target": "branch"},
                {
                    "id": "select",
                    "source": "branch",
                    "target": "review",
                    "condition": {
                        "rules": [{"path": "input.review", "operator": "eq", "value": True}]
                    },
                },
                {"id": "d", "source": "branch", "target": "rejected", "is_default": True},
                {"id": "a", "source": "review", "target": "done", "action": "approve"},
                {"id": "r", "source": "review", "target": "revise", "action": "return"},
                {"id": "x", "source": "review", "target": "rejected", "action": "reject"},
                {"id": "back", "source": "revise", "target": "review"},
            ],
        }
        created = await client.post(
            "/api/workflows", headers=auth, json={"name": "Order", "graph": graph}
        )
        created.raise_for_status()
        workflow = created.json()
        path = f"/api/workflows/{workflow['workflow_id']}"
        assert (
            await client.post(
                path + "/publish", headers=auth, json={"revision": workflow["revision"]}
            )
        ).status_code == 200
        params = {"request_id": "new-order", "input": {"document_id": "ORDER-17", "review": True}}
        started = await client.post(path + "/runs", headers=auth, json=params)
        started.raise_for_status()
        run_id = started.json()["run_id"]
        assert (await client.post(path + "/runs", headers=auth, json=params)).json()[
            "run_id"
        ] == run_id
        waiting = await wait_for_run(client, auth, run_id, "waiting", node="review")
        task = waiting["tasks"][0]
        assert (await decide(client, other_auth, task, "approve")).status_code == 404
        assert (
            await decide(client, reviewer_auth, task, "return", comment="Supply address")
        ).status_code == 200
        waiting = await wait_for_run(client, auth, run_id, "waiting", node="revise")
        supplement = waiting["tasks"][-1]
        assert supplement["document_id"] == "ORDER-17"

    async with octop_client(tmp_octop_home) as (client, _):
        auth = await auth_header(client)
        assert (await decide(client, reviewer_auth, supplement, "complete")).status_code == 400
        assert (
            await decide(
                client, reviewer_auth, supplement, "complete", data={"address": "Warehouse A"}
            )
        ).status_code == 200
        waiting = await wait_for_run(client, auth, run_id, "waiting", node="review")
        task = waiting["tasks"][-1]
        assert task["document_id"] == "ORDER-17"
        assert task["document_version"] == 2
        assert (await decide(client, reviewer_auth, task, "approve")).status_code == 200
        assert (await decide(client, reviewer_auth, task, "approve")).status_code == 200
        completed = await wait_for_run(client, auth, run_id, "completed")
        assert completed["output"] == {
            "document_id": "ORDER-17",
            "version": 2,
            "outcome": "success",
        }
        assert completed["engine_instance_id"] is None
        assert [entry["node_id"] for entry in completed["node_runs"]] == [
            "start",
            "branch",
            "review",
            "revise",
            "review",
            "done",
        ]


async def test_delete_unused_draft_and_archive_workflow_with_history(tmp_octop_home):
    async with octop_client(tmp_octop_home) as (client, _):
        await bootstrap_admin(client, tmp_octop_home)
        auth = await auth_header(client)
        graph = {
            "nodes": [
                {"id": "start", "type": "start", "name": "Start"},
                {"id": "end", "type": "end", "name": "End"},
            ],
            "edges": [{"id": "next", "source": "start", "target": "end"}],
        }
        base = "/api/workflows"

        async def create(name):
            response = await client.post(base, headers=auth, json={"name": name, "graph": graph})
            return response.raise_for_status().json()

        unused = await create("Unused")
        unused_path = f"{base}/{unused['workflow_id']}"
        assert (await client.delete(unused_path, headers=auth)).json() == {"deleted": True}
        assert (await client.get(unused_path, headers=auth)).status_code == 404

        trial = await create("Trial")
        path = f"{base}/{trial['workflow_id']}"
        response = await client.post(
            f"{path}/runs", headers=auth, json={"request_id": "trial", "is_test": True}
        )
        run_id = response.raise_for_status().json()["run_id"]
        await wait_for_run(client, auth, run_id, "completed")
        listing = (await client.get(base, headers=auth)).raise_for_status().json()
        assert listing[0]["workflow_id"] == trial["workflow_id"]
        assert listing[0]["has_runs"] is True
        assert listing[0]["published_version"] == 0
        assert (await client.delete(path, headers=auth)).status_code == 409

        response = await client.patch(path, headers=auth, json={"enabled": False, "archived": True})
        archived = response.raise_for_status().json()
        assert archived["archived"] and not archived["enabled"]
        assert (await client.get(base, headers=auth)).json() == []
        assert (await client.get(f"{base}/runs/{run_id}", headers=auth)).json()[
            "status"
        ] == "completed"
        response = await client.post(
            f"{path}/runs", headers=auth, json={"request_id": "new-trial", "is_test": True}
        )
        assert response.status_code == 400


async def test_workflow_module_permissions_are_separate(tmp_octop_home):
    async with octop_client(tmp_octop_home) as (client, _):
        await bootstrap_admin(client, tmp_octop_home)
        admin_auth = await auth_header(client)
        viewer_auth = await create_user(
            client, admin_auth, username="flow_viewer", permissions=["workflows"]
        )
        editor_auth = await create_user(
            client, admin_auth, username="flow_editor", permissions=["workflow_edit"]
        )
        runner_auth = await create_user(
            client,
            admin_auth,
            username="flow_runner",
            permissions=["workflow_edit", "workflow_publish", "workflow_run"],
        )
        run_only_auth = await create_user(
            client, admin_auth, username="flow_run_only", permissions=["workflow_run"]
        )
        task_auth = await create_user(
            client, admin_auth, username="flow_tasker", permissions=["workflow_tasks"]
        )
        operator_auth = await create_user(
            client, admin_auth, username="flow_operator", permissions=["workflow_operate"]
        )

        graph = {
            "nodes": [
                {"id": "start", "type": "start", "name": "Start"},
                {"id": "end", "type": "end", "name": "End"},
            ],
            "edges": [{"id": "next", "source": "start", "target": "end"}],
        }
        created = await client.post(
            "/api/workflows", headers=admin_auth, json={"name": "Permission flow", "graph": graph}
        )
        workflow = created.raise_for_status().json()
        path = f"/api/workflows/{workflow['workflow_id']}"
        published = await client.post(
            path + "/publish", headers=admin_auth, json={"revision": workflow["revision"]}
        )
        published.raise_for_status()
        started = await client.post(
            path + "/runs", headers=admin_auth, json={"request_id": "permission-seed", "input": {}}
        )
        run_id = started.raise_for_status().json()["run_id"]

        assert (await client.get("/api/workflows", headers=viewer_auth)).status_code == 200
        assert (
            await client.get("/api/workflows/resources", headers=viewer_auth)
        ).status_code == 403
        assert (await client.get("/api/workflows", headers=editor_auth)).status_code == 200
        assert (
            await client.get("/api/workflows/resources", headers=editor_auth)
        ).status_code == 200
        assert (
            await client.post("/api/workflows", headers=run_only_auth, json={"name": "Denied"})
        ).status_code == 403
        assert (
            await client.get(
                "/api/workflows/resources/tools?agent_id=main&server_name=unused",
                headers=run_only_auth,
            )
        ).status_code == 403

        assert (
            await client.post(
                path + "/runs",
                headers=run_only_auth,
                json={"request_id": "foreign-run", "input": {}},
            )
        ).status_code == 404

        own_draft = await client.post(
            "/api/workflows", headers=runner_auth, json={"name": "Runner flow", "graph": graph}
        )
        own_workflow = own_draft.raise_for_status().json()
        own_path = f"/api/workflows/{own_workflow['workflow_id']}"
        own_published = await client.post(
            own_path + "/publish", headers=runner_auth, json={"revision": own_workflow["revision"]}
        )
        own_published.raise_for_status()
        runner_start = await client.post(
            own_path + "/runs",
            headers=runner_auth,
            json={"request_id": "runner-start", "input": {}},
        )
        assert runner_start.status_code == 201
        assert (await client.get("/api/workflows/runs", headers=runner_auth)).status_code == 200
        assert (await client.get("/api/workflows/tasks", headers=runner_auth)).status_code == 403

        assert (await client.get("/api/workflows/tasks", headers=task_auth)).status_code == 200
        assert (await client.get("/api/workflows", headers=task_auth)).status_code == 403
        assert (await client.get("/api/workflows/runs", headers=task_auth)).status_code == 403

        assert (await client.get("/api/workflows/runs", headers=operator_auth)).status_code == 200
        assert (
            await client.get(f"/api/workflows/runs/{run_id}", headers=operator_auth)
        ).status_code == 200
        assert (
            await client.post(
                path + "/runs",
                headers=operator_auth,
                json={"request_id": "denied-start", "input": {}},
            )
        ).status_code == 403
