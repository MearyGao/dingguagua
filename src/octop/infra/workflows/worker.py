"""Advance persisted workflows using the Octop asyncio event loop."""

from __future__ import annotations

import asyncio
import json
import logging
from contextlib import suppress
from typing import TYPE_CHECKING, Any

from octop.infra.db.lease import RENEW_SECONDS
from octop.infra.db.repos._base import now_ts
from octop.infra.db.repos.workflows import LOCAL_ENGINE, WorkflowRepo, WorkflowRow
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.utils.ulid import new_ulid
from octop.infra.workflows.execution import execute_expert, execute_tool, execution_user
from octop.infra.workflows.models import (
    AgentConfig,
    ApprovalConfig,
    EndConfig,
    SupplementConfig,
    ToolConfig,
    WorkflowEdge,
    WorkflowGraph,
    WorkflowNode,
)
from octop.infra.workflows.service import eligible_handler
from octop.infra.workflows.variables import choose_condition_edge, resolve_mapping

if TYPE_CHECKING:
    from octop.infra.server import OctopServer

logger = logging.getLogger(__name__)


class WorkflowWorker:
    def __init__(self, server: OctopServer) -> None:
        self.server = server
        self._task: asyncio.Task[None] | None = None
        self._wake = asyncio.Event()
        self._active: dict[str, asyncio.Task[None]] = {}

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self.run(), name="octop-workflows")

    def wake(self) -> None:
        self._wake.set()

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            with suppress(asyncio.CancelledError):
                await self._task
            self._task = None
        for task in self._active.values():
            task.cancel()
        await asyncio.gather(*self._active.values(), return_exceptions=True)
        self._active.clear()

    async def run(self) -> None:
        while True:
            self._wake.clear()
            self._active = {key: task for key, task in self._active.items() if not task.done()}
            services = self.server.services
            slots = 4 - len(self._active)
            if services is not None and slots:
                try:
                    ready = services.workflow_repo.ready_local_runs(limit=slots)
                except Exception:
                    logger.exception("Could not read ready workflow runs")
                    ready = []
                for row in ready:
                    run_id = str(row["run_id"])
                    if run_id not in self._active:
                        self._active[run_id] = asyncio.create_task(
                            self.dispatch(services.workflow_repo, run_id)
                        )
            with suppress(TimeoutError):
                await asyncio.wait_for(self._wake.wait(), timeout=1)

    async def _renew(
        self, repo: WorkflowRepo, run_id: str, token: str, owner: asyncio.Task[Any]
    ) -> None:
        while True:
            await asyncio.sleep(RENEW_SECONDS)
            try:
                renewed = repo.renew_run(run_id, token)
            except Exception:
                logger.exception("Could not renew workflow lease for %s", run_id)
                renewed = False
            if not renewed:
                owner.cancel()
                return

    async def dispatch(self, repo: WorkflowRepo, run_id: str) -> None:
        token = new_ulid()
        try:
            if not repo.claim_run(run_id, token):
                return
        except Exception:
            logger.exception("Could not claim workflow run %s", run_id)
            return
        owner = asyncio.current_task()
        assert owner is not None
        renewal = asyncio.create_task(self._renew(repo, run_id, token, owner))
        try:
            row = repo.get_run(run_id)
            if row is None or row["engine_definition_id"] != LOCAL_ENGINE:
                return
            if row["status"] == "cancelling":
                repo.cancel_local_run(run_id, token)
            elif row["status"] in {"queued", "running", "waiting"}:
                await self.advance(repo, row, token)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Workflow dispatch failed for %s", run_id)
        finally:
            renewal.cancel()
            with suppress(asyncio.CancelledError):
                await renewal
            try:
                repo.release_run(run_id, token)
            except Exception:
                logger.exception("Could not release workflow lease for %s", run_id)
            self.wake()

    async def advance(self, repo: WorkflowRepo, run: WorkflowRow, token: str) -> None:
        run_id = run["run_id"]
        expected = run["status"]
        attempt: WorkflowRow | None = None
        node: WorkflowNode | None = None
        try:
            graph = WorkflowGraph.model_validate(run["graph"])
            context = run["context"]
            cursor = int(context.get("step", 0))
            if cursor >= 1000:
                raise ValueError("Workflow step limit exceeded")
            node = (
                next(n for n in graph.nodes if n.id == run["current_node_id"])
                if cursor
                else next(n for n in graph.nodes if n.type == "start")
            )
            job_id = f"{run_id}:{cursor}"
            edges = [edge for edge in graph.edges if edge.source == node.id]
            if expected == "waiting":
                self.resume_task(repo, run, node, edges, job_id, token)
                return
            if not repo.update_run(
                run_id,
                expected_status=expected,
                lease_token=token,
                status="running",
                current_node_id=node.id,
            ):
                return
            expected = "running"
            previous = repo.get_node_by_job(job_id)
            attempt = repo.begin_node(
                node_run_id=new_ulid(),
                run_id=run_id,
                node_id=node.id,
                node_name=node.name,
                job_id=job_id,
                input=context["input"],
                request_id=job_id,
            )
            if node.type in {"approval", "supplement"}:
                self.open_task(repo, run, node, job_id, token)
                return
            if attempt["status"] == "failed":
                repo.reset_node(attempt["node_run_id"])
            if attempt["status"] == "completed":
                output = attempt["output"]
            else:
                thread_id = new_ulid() if node.type == "agent" else None
                output = await self.execute_node(
                    run, node, graph, job_id, thread_id, recovering=previous is not None
                )
                # Persist the result before advancing. A restart can reuse this completed step.
                json.dumps(output, allow_nan=False)
                if not repo.renew_run(run_id, token):
                    return
                repo.finish_node(
                    attempt["node_run_id"], status="completed", output=output, thread_id=thread_id
                )
            if node.type == "end":
                if repo.update_run(
                    run_id,
                    expected_status=expected,
                    lease_token=token,
                    status="completed",
                    output=output,
                    finished_at=now_ts(),
                ):
                    self.event(repo, run, job_id, "completed", node.name)
                return
            target = (
                next(e.target for e in edges if e.id == output["edge_id"])
                if node.type == "condition"
                else edges[0].target
            )
            self.store_output(context, node.id, output)
            repo.update_run(
                run_id,
                expected_status=expected,
                lease_token=token,
                status="queued",
                current_node_id=target,
                context=context,
            )
        except Exception as exc:
            code = exc.code if isinstance(exc, OctopError) else ErrorCode.WORKFLOW_EXECUTION_FAILED
            if attempt and attempt["status"] != "completed" and repo.renew_run(run_id, token):
                repo.finish_node(attempt["node_run_id"], status="failed", error=code.value)
            if repo.update_run(
                run_id,
                expected_status=expected,
                lease_token=token,
                status="failed",
                error=code.value,
                finished_at=now_ts(),
            ):
                self.event(repo, run, new_ulid(), "failed", node.name if node else run["name"])
                logger.warning(
                    "Workflow %s node %s failed (%s)",
                    run_id,
                    node.id if node else None,
                    type(exc).__name__,
                )

    def open_task(
        self, repo: WorkflowRepo, run: WorkflowRow, node: WorkflowNode, job_id: str, token: str
    ) -> None:
        services = self.server.services
        assert services is not None
        context = run["context"]
        config = (
            ApprovalConfig.model_validate(node.config)
            if node.type == "approval"
            else SupplementConfig.model_validate(node.config)
        )
        if not eligible_handler(services, self.server.user_manager, config):
            raise OctopError(ErrorCode.WORKFLOW_TASK_INVALID, "No authorized workflow task handler")
        resolved_id = resolve_mapping(config.document_id, context)
        system = context["system"]
        previous_id = system.get("document_id")
        if isinstance(config, SupplementConfig) and config.mode == "revise" and not previous_id:
            raise OctopError(
                ErrorCode.WORKFLOW_TASK_INVALID, "Revision requires an existing document"
            )
        document_id = str(resolved_id if resolved_id is not None else previous_id or run["run_id"])
        if previous_id and previous_id != document_id:
            raise OctopError(ErrorCode.WORKFLOW_TASK_INVALID, "Document identity changed")
        version = int(system["document_version"])
        if isinstance(config, ApprovalConfig) and config.document_version is not None:
            configured_version = int(resolve_mapping(config.document_version, context))
            if system.get("revised") and configured_version != version:
                raise OctopError(ErrorCode.WORKFLOW_TASK_INVALID, "Document version changed")
            version = configured_version
        system.update(document_id=document_id, document_version=version)
        fields = (
            [field.model_dump(mode="json") for field in config.fields]
            if isinstance(config, SupplementConfig)
            else []
        )
        repo.upsert_task(
            task_id=job_id,
            run_id=run["run_id"],
            workflow_id=run["workflow_id"],
            workflow_name=run["name"],
            node_id=node.id,
            node_name=node.name,
            type=node.type,
            assignee_id=config.assignee_id,
            candidate_group_id=config.candidate_group_id,
            input=context,
            fields=fields,
            document_id=document_id,
            document_version=version,
        )
        repo.update_run(
            run["run_id"],
            expected_status="running",
            lease_token=token,
            status="waiting",
            context=context,
        )

    def resume_task(
        self,
        repo: WorkflowRepo,
        run: WorkflowRow,
        node: WorkflowNode,
        edges: list[WorkflowEdge],
        job_id: str,
        token: str,
    ) -> None:
        task = repo.get_task(job_id)
        if task is None or task["status"] != "completing":
            return
        context = run["context"]
        version = task["document_version"]
        if node.type == "supplement" and node.config.get("mode") == "revise":
            version += 1
            context["system"].update(document_version=version, revised=True)
        output = {
            "action": task["action"],
            "comment": task["comment"],
            "data": task["data"],
            "document_id": task["document_id"],
            "document_version": version,
        }
        target = (
            next(edge.target for edge in edges if edge.action == task["action"])
            if node.type == "approval"
            else edges[0].target
        )
        self.store_output(context, node.id, output)
        attempt = repo.get_node_by_job(job_id)
        if attempt is not None:
            repo.finish_node(attempt["node_run_id"], status="completed", output=output)
        if repo.resume_local_task(job_id, run["run_id"], token, context=context, next_node=target):
            self.event(
                repo, run, job_id, "task_completed", node.name, task["decision_user_id"], output
            )

    @staticmethod
    def store_output(context: dict[str, Any], node_id: str, output: Any) -> None:
        context["nodes"][node_id] = {"output": output}
        context["step"] = int(context.get("step", 0)) + 1

    @staticmethod
    def event(
        repo: WorkflowRepo,
        run: WorkflowRow,
        event_id: str,
        event_type: str,
        message: str,
        actor: int | None = None,
        data: dict[str, Any] | None = None,
    ) -> None:
        repo.add_event(
            event_id=event_id,
            run_id=run["run_id"],
            workflow_id=run["workflow_id"],
            actor_id=actor,
            event_type=event_type,
            message=message,
            data=data,
        )

    async def execute_node(
        self,
        run: WorkflowRow,
        node: WorkflowNode,
        graph: WorkflowGraph,
        request_id: str,
        thread_id: str | None,
        *,
        recovering: bool,
    ) -> Any:
        context = run["context"]
        if node.type == "start":
            return context["input"]
        if node.type == "end":
            config = EndConfig.model_validate(node.config)
            return {**resolve_mapping(config.result, context), "outcome": config.outcome}
        if node.type == "condition":
            edge = choose_condition_edge([e for e in graph.edges if e.source == node.id], context)
            return {"edge_id": edge.id}
        user = execution_user(self.server, run["initiator_id"])
        if node.type == "agent":
            assert thread_id is not None
            return await execute_expert(
                self.server, user, AgentConfig.model_validate(node.config), context, thread_id
            )
        return await execute_tool(
            self.server,
            user,
            ToolConfig.model_validate(node.config),
            context,
            request_id,
            recovering=recovering,
        )
