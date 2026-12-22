from __future__ import annotations

import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend.lsc import camara_virtual


def test_decodificar_cuadro_rgb_y_redimensionar() -> None:
    img = Image.new("RGB", (160, 90), color=(212, 255, 58))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)

    cuadro = camara_virtual.decodificar_cuadro_rgb(buf.getvalue(), 320, 180)
    assert cuadro.shape == (180, 320, 3)
    assert cuadro.dtype.name == "uint8"
    # El color lima tiene G alto (> 220) y B bajo (< 100)
    assert int(cuadro[90, 160, 1]) > 220
    assert int(cuadro[90, 160, 2]) < 100


def test_get_estado_camara_virtual_sin_driver(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(camara_virtual, "_pyvirtualcam_disponible", lambda: True)
    monkeypatch.setattr(camara_virtual, "detectar_driver_windows", lambda: None)

    r = cliente.get("/camara-virtual/estado")
    assert r.status_code == 200
    datos = r.json()
    assert datos["pyvirtualcam_instalado"] is True
    assert datos["disponible"] is False
    assert datos["driver_detectado"] is None


def test_get_estado_camara_virtual_con_obs(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(camara_virtual, "_pyvirtualcam_disponible", lambda: True)
    monkeypatch.setattr(camara_virtual, "detectar_driver_windows", lambda: "OBS Virtual Camera")

    r = cliente.get("/camara-virtual/estado")
    assert r.status_code == 200
    datos = r.json()
    assert datos["disponible"] is True
    assert datos["driver_detectado"] == "OBS Virtual Camera"
