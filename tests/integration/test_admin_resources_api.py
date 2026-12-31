"""Admin resource overview returns only safe cross-user resource metadata."""

from tests.support.app import octop_client
from tests.support.auth import auth_header, bootstrap_admin, create_user, resolve_user_id


async def test_admin_resources_are_permission_gated_and_credentials_are_not_returned(
    tmp_octop_home,
):
    async with octop_client(tmp_octop_home) as (client, server):
        await bootstrap_admin(client, tmp_octop_home)
        admin_auth = await auth_header(client)
        user_auth = await create_user(
            client,
            admin_auth,
            username="resource_owner",
            permissions=["admin_resources"],
        )
        no_permission_auth = await create_user(
            client, admin_auth, username="resource_viewer", permissions=[]
        )
        owner_id = await resolve_user_id(client, admin_auth, "resource_owner")
        second_owner_id = await resolve_user_id(client, admin_auth, "resource_viewer")

        agent_id = server.services.agent_repo.create(
            agent_id="resource_owner_expert",
            user_id=owner_id,
            name="Owner expert",
            description="A resource overview fixture",
            config_json="{}",
            kind="expert",
        )
        server.services.repos.connector_repo.create(
            instance_id="resource-owner-connector",
            user_id=owner_id,
            kind="notion",
            display_name="Owner connector",
            mcp_server_name="notion-owner",
            config_json='{"description":"Safe description"}',
        )
        from octop.infra.connectors.service import ConnectorService

        connector_service = ConnectorService(
            repo=server.services.repos.connector_repo,
            secret_repo=server.services.secret_repo,
            settings_repo=server.services.settings_repo,
            config=server.services.config,
        )
        for user_id in (owner_id, second_owner_id):
            connector_service.put_custom_servers(
                user_id,
                {
                    "crm": {
                        "transport": "streamable_http",
                        "url": "https://mcp.example.com",
                        "display_name": "CRM connector",
                        "headers": {"Authorization": "prototype-token-literal"},
                    }
                },
            )

        denied = await client.get("/api/admin/resources/experts", headers=no_permission_auth)
        assert denied.status_code == 403

        own_experts = await client.get("/api/admin/resources/experts", headers=user_auth)
        assert own_experts.status_code == 200
        assert any(item["agent_id"] == agent_id for item in own_experts.json())
        assert any(item["agent_id"] == "main" for item in own_experts.json())

        admin_experts = await client.get("/api/admin/resources/experts", headers=admin_auth)
        assert admin_experts.status_code == 200
        expert = next(item for item in admin_experts.json() if item["agent_id"] == agent_id)
        assert expert["owner_username"] == "resource_owner"

        admin_connectors = await client.get("/api/admin/resources/connectors", headers=admin_auth)
        assert admin_connectors.status_code == 200
        connector = next(
            item
            for item in admin_connectors.json()
            if item["instance_id"] == "resource-owner-connector"
        )
        assert connector["owner_username"] == "resource_owner"
        assert "credential_blob" not in connector
        assert "api_key" not in connector
        custom_rows = [
            item for item in admin_connectors.json() if item["display_name"] == "CRM connector"
        ]
        assert len(custom_rows) == 2
        assert custom_rows[0]["instance_id"] != custom_rows[1]["instance_id"]
        assert "prototype-token-literal" not in admin_connectors.text
