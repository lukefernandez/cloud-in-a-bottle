"""The dashboard's welcome tour: its cards for each seed-app state, how it goes away, and the API behind that."""

from __future__ import annotations

import html
import json
import os
import re
import sqlite3
from collections.abc import Iterator
from contextlib import closing
from pathlib import Path
from typing import Any

import pytest
from litestar import Litestar
from litestar.di import Provide
from litestar.plugins.jinja import JinjaTemplateEngine
from litestar.template.config import TemplateConfig
from litestar.testing import TestClient

import compute_space.web.app as web_app
from compute_space.config import Config
from compute_space.config import provide_config
from compute_space.config import set_active_config
from compute_space.core.welcome import read_welcome_dismissed
from compute_space.db import provide_db
from compute_space.db.connection import init_db
from compute_space.web.app import _template_globals
from compute_space.web.routes.api.welcome import dismiss_welcome
from compute_space.web.routes.pages.apps import dashboard

from ._litestar_helpers import auth_cookie
from .conftest import _make_test_config

SEED = "https://github.com/example/photos"


@pytest.fixture
def cfg(tmp_path: Path) -> Iterator[Config]:
    config = _make_test_config(tmp_path, zone_domain="alice-zone.example.com").evolve(seed_apps=[SEED])
    init_db(config.db_path)
    yield config


def _build_app(cfg: Config) -> Litestar:
    web_dir = Path(web_app.__file__).resolve().parent
    template_config: TemplateConfig[JinjaTemplateEngine] = TemplateConfig(
        directory=web_dir / "templates",
        engine=JinjaTemplateEngine,
    )

    def _install_globals(app: Litestar) -> None:
        engine = app.template_engine
        if isinstance(engine, JinjaTemplateEngine):
            engine.engine.globals.update(_template_globals(cfg, web_dir / "static"))

    return Litestar(
        route_handlers=[dashboard, dismiss_welcome],
        template_config=template_config,
        dependencies={
            "config": Provide(provide_config, sync_to_thread=False),
            "db": Provide(provide_db),
        },
        on_startup=[_install_globals],
        openapi_config=None,
    )


def _client(cfg: Config) -> TestClient[Litestar]:
    set_active_config(cfg)
    client = TestClient(app=_build_app(cfg))
    client.cookies.update(auth_cookie(cfg, username="owner"))
    return client


def _insert_app(cfg: Config, name: str, repo_url: str | None, status: str) -> None:
    with closing(sqlite3.connect(cfg.db_path)) as db:
        db.execute(
            "INSERT INTO apps (app_id, name, version, repo_path, repo_url, local_port, status)"
            " VALUES (?, ?, '1.0', ?, ?, ?, ?)",
            (f"{name:x>12}"[:12], name, f"/tmp/{name}", repo_url, 19000 + len(name), status),
        )
        db.commit()


def _dashboard(cfg: Config) -> str:
    with _client(cfg) as client:
        resp = client.get("/dashboard")
    assert resp.status_code == 200
    return resp.text


def _panel_state(body: str) -> str | None:
    match = re.search(r'<div class="tour" id="welcome" data-state="([a-z]+)" hidden>', body)
    return match.group(1) if match else None


def _steps(body: str) -> list[tuple[str, str]]:
    """Each tour card's target (``|``-separated, most preferred first; empty for a centered card) and title."""
    return [
        (html.unescape(target), html.unescape(title))
        for target, title in re.findall(
            r'<section class="tour__step" data-target="([^"]*)"[^>]*>\s*<h2 class="tour__title" id="tour-title-\d+">([^<]*)',
            body,
        )
    ]


def test_tour_walks_from_welcome_to_the_seed_app_the_catalog_and_the_default_apps(cfg: Config) -> None:
    _insert_app(cfg, "photos", SEED, "building")
    body = _dashboard(cfg)
    assert _panel_state(body) == "installing"
    assert _steps(body) == [
        ("", "Welcome to your Cloud in a Bottle"),
        (".app-row[data-app-name='photos']", "Here's Photos."),
        ("#new-app-btn", "Run more than one app."),
        (".app-group[data-group='default']|.tabs", "Everything else is already wired up."),
    ]
    assert "<code>alice-zone.example.com</code>: behind your login, and yours to keep." in body
    assert '<span class="tour__progress">1 of 4</span>' in body
    assert 'data-group="default"' not in body  # no default apps installed: the tour falls back to the tabs
    assert re.search(r'data-app-id="xxxxxxphotos"\s+data-state="installing"', body)
    assert "Installing Photos…" in body and "Photos is ready" in body  # both pill states, CSS picks one


def test_tour_shows_the_seed_app_installing_before_its_row_exists(cfg: Config) -> None:
    body = _dashboard(cfg)
    assert _panel_state(body) == "installing"
    assert ("", "Here's Photos.") in _steps(body)  # named from the URL until the install names it; no row to point at
    assert 'data-tour="open"' not in body  # nothing to open yet: the last card goes to the dashboard
    assert re.search(r'data-tour="dismiss"\s+data-when="installing stopped failed running">Go to dashboard<', body)


def test_tour_follows_the_installed_app(cfg: Config) -> None:
    _insert_app(cfg, "photos", SEED, "running")
    body = _dashboard(cfg)
    assert _panel_state(body) == "running"
    assert re.search(r'data-app-id="xxxxxxphotos"\s+data-state="running"', body)
    assert re.search(
        r'href="http://photos.alice-zone.example.com/" target="_blank" rel="noopener"\s+'
        r'data-tour="open" data-when="running">Open Photos →</a>',
        body,
    )


def test_failed_install_opens_on_a_failure_card_with_a_retry(cfg: Config) -> None:
    os.makedirs(os.path.dirname(cfg.default_apps_sentinel_path), exist_ok=True)
    Path(cfg.default_apps_sentinel_path).write_text(
        json.dumps({SEED: {"status": "failed", "attempts": 3, "error": "clone: no such host"}})
    )
    body = _dashboard(cfg)
    assert _panel_state(body) == "failed"
    assert "Photos couldn't be installed" in body
    assert '<p class="tour__error">clone: no such host</p>' in body
    assert re.search(
        r'data-tour="retry"\s+href="/add_app\?repo=https%3A//github.com/example/photos">Retry install</a>', body
    )


def test_failed_app_with_a_row_retries_from_its_detail_page(cfg: Config) -> None:
    _insert_app(cfg, "photos", SEED, "error")
    body = _dashboard(cfg)
    assert _panel_state(body) == "failed"
    assert re.search(r'data-tour="retry"\s+href="/app_detail/photos">Retry install</a>', body)
    assert 'data-failed data-target=".app-row[data-app-name=&#39;photos&#39;]"' in body


def test_without_seed_apps_the_tour_has_three_cards(tmp_path: Path) -> None:
    config = _make_test_config(tmp_path, zone_domain="alice-zone.example.com")
    init_db(config.db_path)
    body = _dashboard(config)
    assert _panel_state(body) == "none"
    assert [title for _, title in _steps(body)] == [
        "Welcome to your Cloud in a Bottle",
        "Pick your first app.",
        "Everything else is already wired up.",
    ]
    assert '<span class="tour__progress">1 of 3</span>' in body
    assert "tour-seed" not in body and "data-failed" not in body


def test_catalog_card_points_at_the_installed_catalog_or_the_new_button(cfg: Config) -> None:
    with _client(cfg) as client:
        before = client.get("/dashboard").text
        assert ("#new-app-btn", "Run more than one app.") in _steps(before)
        _insert_app(cfg, "catalog", "https://github.com/cloud-in-a-bottle/app-catalog", "running")
        after = client.get("/dashboard").text
    assert (".app-row[data-app-name='catalog']|#new-app-btn", "Run more than one app.") in _steps(after)


def test_dismissing_records_the_choice_and_hides_the_tour(cfg: Config) -> None:
    with _client(cfg) as client:
        assert 'id="welcome"' in client.get("/dashboard").text
        resp = client.post("/api/welcome/dismiss", headers={"origin": "http://testserver.local"})
        assert resp.status_code == 200
        assert resp.json() == {"dismissed": True}
        assert 'id="welcome"' not in client.get("/dashboard").text
    with closing(sqlite3.connect(cfg.db_path)) as db:
        db.row_factory = sqlite3.Row
        assert read_welcome_dismissed(db)


def test_dismiss_requires_the_owner(cfg: Config) -> None:
    set_active_config(cfg)
    with TestClient(app=_build_app(cfg)) as client:
        resp = client.post("/api/welcome/dismiss")
    assert resp.status_code in (302, 401, 403)
    with closing(sqlite3.connect(cfg.db_path)) as db:
        db.row_factory = sqlite3.Row
        assert not read_welcome_dismissed(db)


def test_dashboard_no_longer_renders_the_tiles_or_the_welcome_strip(cfg: Config) -> None:
    body: Any = _dashboard(cfg)
    assert "card-grid" not in body
    assert "Browse the catalog" not in body
    assert "welcome-steps" not in body and "data-spotlight" not in body
