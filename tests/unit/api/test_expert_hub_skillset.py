"""Skill-package market reads cards directly from SkillHub."""

from __future__ import annotations

import pytest

from octop.api.routers import experts as experts_router
from octop.infra.agents.experts.skillhub_market import (
    SkillHubMarketError,
    SkillHubMarketErrorKind,
    SkillHubSkillset,
)
from octop.infra.errors import ErrorCode, OctopError


def _card(slug: str, scene: str) -> dict[str, str]:
    return {"slug": slug, "scene": scene}


async def test_expert_hub_without_skillset_keeps_the_full_catalog(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail_skillsets(*_args: object, **_kwargs: object) -> object:
        raise AssertionError("skillset catalog should stay unused")

    def fake_list(
        q: str,
        scene: str,
        *,
        only_slugs: set[str] | None = None,
    ) -> tuple[list[dict[str, str]], list[str]]:
        del q, scene
        assert only_slugs is None
        return [_card("wechat-ops", "tech"), _card("writing", "content-creation")], [
            "content-creation",
            "tech",
        ]

    monkeypatch.setattr(experts_router, "browse_skillsets", fail_skillsets)
    monkeypatch.setattr(experts_router, "list_market_experts", fake_list)
    monkeypatch.setattr(experts_router, "featured_expert_template_ids", lambda: frozenset())

    body = await experts_router.list_expert_hub(_=None)
    assert [item["slug"] for item in body["items"]] == ["wechat-ops", "writing"]


async def test_expert_hub_skillset_uses_skillhub_cards_directly(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fake_browse(q: str, *, scene: str) -> tuple[list[SkillHubSkillset], list[str]]:
        assert q == "write"
        assert scene == "content-creation"
        return [
            SkillHubSkillset(
                slug="writing",
                display_name="写作",
                display_name_en="Writing",
                summary="辅助写作",
                summary_en="Writing assistant",
                scene="content-creation",
                icon_url="https://cdn.skillhub.cn/icons/writing.png",
                skill_slugs=("outline", "polish"),
                skill_count=2,
            )
        ], ["content-creation"]

    def fail_portal(*_args: object, **_kwargs: object) -> object:
        raise AssertionError("portal catalog should stay unused")

    monkeypatch.setattr(experts_router, "browse_skillsets", fake_browse)
    monkeypatch.setattr(experts_router, "list_market_experts", fail_portal)
    monkeypatch.setattr(experts_router, "featured_expert_template_ids", lambda: frozenset())

    body = await experts_router.list_expert_hub(
        q="write",
        scene="content-creation",
        skillset=True,
        _=None,
    )
    assert [item["slug"] for item in body["items"]] == ["writing"]
    card = body["items"][0]
    assert card["id"] == "writing"
    assert card["label"] == {"zh": "写作专家", "en": "Writing Expert"}
    assert card["description"] == {"zh": "辅助写作", "en": "Writing assistant"}
    assert card["scene"] == "content-creation"
    assert card["icon_url"] == "https://cdn.skillhub.cn/icons/writing.png"
    assert card["icon_name"] == "pen-tool"
    assert card["color"] == "#c026d3"
    assert card["skill_slugs"] == ["outline", "polish"]
    assert card["skill_count"] == 2
    assert card["source"] == "skillhub"
    assert card["task_examples"]
    assert card["featured"] is False
    assert body["scenes"] == ["content-creation"]


async def test_expert_hub_skillset_maps_catalog_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail_skillsets(*_args: object, **_kwargs: object) -> object:
        raise SkillHubMarketError(
            "skillset list down",
            kind=SkillHubMarketErrorKind.UPSTREAM_FAILED,
        )

    monkeypatch.setattr(experts_router, "browse_skillsets", fail_skillsets)

    with pytest.raises(OctopError) as raised:
        await experts_router.list_expert_hub(skillset=True, _=None)
    assert raised.value.code == ErrorCode.EXPERT_MARKET_FAILED
