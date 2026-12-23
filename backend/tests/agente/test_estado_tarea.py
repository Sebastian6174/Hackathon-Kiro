from __future__ import annotations

import base64
import io

import httpx
import pytest
from PIL import Image

from backend.agente import estado_tarea, llm_proveedores, motor, pantalla_windows


def _jpeg_b64(color: tuple[int, int, int], rect: tuple[int, int, int, int] | None = None) -> str:
    img = Image.new("RGB", (120, 90), color)
    if rect is not None:
        from PIL import ImageDraw

        ImageDraw.Draw(img).rectangle(rect, fill=(255, 255, 255))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=75)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def test_extraer_subobjetivos_flujo_whatsapp() -> None:
    nodos = estado_tarea.extraer_subobjetivos(
        "entra a whatsapp web, copia un mensaje de un chat especifico y pegalo en el bloc de notas"
    )
    assert len(nodos) == 3
    assert "whatsapp" in nodos[0].lower()
    assert "copia" in nodos[1].lower()
    assert "pega" in nodos[2].lower()


def test_grafo_detecta_ciclo_visual_menu_whatsapp_y_aborta_al_segundo() -> None:
    img_a = _jpeg_b64((20, 20, 20))
    img_b = _jpeg_b64((20, 20, 20), rect=(20, 10, 100, 80))

    grafo = estado_tarea.GrafoEjecucion(
        "entra a whatsapp web, copia un mensaje y pegalo en bloc de notas",
        anti_bucle=True,
    )
    grafo.registrar_captura_inicial(img_a)

    # Paso 1: abrir URL -> marca primer nodo como hecho
    r1 = grafo.registrar_paso(1, "abrir_url", {"url": "https://web.whatsapp.com"}, imagen_b64=img_a)
    assert grafo.nodos[0][1] == "hecho"
    assert r1.abortar_por_bucle is False

    # Paso 2: abre menú (A -> B)
    r2 = grafo.registrar_paso(2, "clic", {"x": 400, "y": 300}, imagen_b64=img_b)
    assert r2.delta == "CAMBIO"
    assert r2.alerta_bucle is None

    # Paso 3: cierra menú (B -> A) -> primer ciclo detectado: avisa y pide imagen nítida
    r3 = grafo.registrar_paso(3, "clic", {"x": 460, "y": 360}, imagen_b64=img_a)
    assert r3.delta == "REVERTIDO"
    assert r3.alerta_bucle is not None and "ALERTA BUCLE" in r3.alerta_bucle
    assert r3.subir_calidad_visual is True
    assert r3.abortar_por_bucle is False

    # Paso 4: vuelve a abrir (A -> B)
    grafo.registrar_paso(4, "clic", {"x": 600, "y": 300}, imagen_b64=img_b)
    # Paso 5: vuelve a cerrar (B -> A) -> segundo ciclo: aborta temprano
    r5 = grafo.registrar_paso(5, "clic", {"x": 640, "y": 350}, imagen_b64=img_a)
    assert r5.delta == "REVERTIDO"
    assert r5.abortar_por_bucle is True

    resumen = grafo.resumen_compacto()
    assert "[GRAFO]" in resumen
    assert len(resumen) < 350
    msg = grafo.mensaje_parada_bucle()
    assert "Alcancé a completar" in msg
    assert "Quedó pendiente" in msg


def test_grafo_detecta_clics_cercanos_repetidos() -> None:
    img = _jpeg_b64((40, 40, 40))
    grafo = estado_tarea.GrafoEjecucion("haz clic en copiar", anti_bucle=True)
    grafo.registrar_captura_inicial(img)

    r1 = grafo.registrar_paso(1, "clic", {"x": 510, "y": 340}, imagen_b64=img)
    assert r1.alerta_bucle is None
    r2 = grafo.registrar_paso(2, "clic", {"x": 518, "y": 345}, imagen_b64=img)
    assert r2.alerta_bucle is not None
    assert r2.abortar_por_bucle is False
    r3 = grafo.registrar_paso(3, "clic", {"x": 514, "y": 342}, imagen_b64=img)
    assert r3.abortar_por_bucle is True


@pytest.mark.anyio
async def test_motor_respeta_flag_anti_bucle_y_no_quema_20_pasos(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    img = _jpeg_b64((25, 25, 25))
    cap = pantalla_windows.CapturaPantalla(
        jpeg_b64=img,
        ancho_real=1920,
        alto_real=1080,
        ancho_imagen=120,
        alto_imagen=90,
        ventana_activa="WhatsApp",
        ventanas_abiertas=["WhatsApp"],
    )
    llamadas_llm = {"n": 0}

    def handler(_req: httpx.Request) -> httpx.Response:
        llamadas_llm["n"] += 1
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [{"functionCall": {"name": "clic", "args": {"x": 500, "y": 500}}}]
                        }
                    }
                ]
            },
        )

    monkeypatch.setattr(llm_proveedores, "_transporte", httpx.MockTransport(handler))
    monkeypatch.setattr(pantalla_windows, "capturar_pantalla_jpeg", lambda *_a, **_k: cap)
    monkeypatch.setattr(pantalla_windows, "capturar_alrededor_clic_jpeg", lambda *_a, **_k: (cap, (340, 290, 660, 710)))
    monkeypatch.setattr(pantalla_windows, "capturar_ventana_activa_jpeg", lambda *_a, **_k: (cap, None))
    monkeypatch.setattr(pantalla_windows, "ventana_activa_titulo", lambda: "WhatsApp")
    monkeypatch.setattr(pantalla_windows, "mover_y_clic", lambda *_a, **_k: "Clic realizado")
    monkeypatch.setattr(pantalla_windows, "tecla_escape_presionada", lambda: False)

    # Con anti_bucle=True corta en 3 pasos (en vez de agotar max_pasos=12)
    pet = motor.PeticionAgente(
        objetivo="Copia el mensaje en pantalla",
        proveedor="gemini",
        modelo="gemini-4-hydrogen",
        api_key="clave-test",
        modo_skydive=True,
        usar_mcp=False,
        anti_bucle=True,
        max_pasos=12,
    )
    res = await motor.ejecutar_agente(pet)
    assert res.ok is False
    assert res.bucle_detectado is True
    assert len(res.pasos) == 3

    # Con anti_bucle=False continúa hasta max_pasos=4
    pet_sin = pet.model_copy(update={"anti_bucle": False, "max_pasos": 4})
    res_sin = await motor.ejecutar_agente(pet_sin)
    assert res_sin.bucle_detectado is False
    assert len(res_sin.pasos) == 4


def test_capturar_region_normaliza_protege_privacidad_y_no_altera_delta_grafo(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 1) Normalización y orden invertido + tamaño mínimo
    caja = pantalla_windows._normalizar_caja_region(700, 600, 300, 200)
    assert caja == (300.0, 200.0, 700.0, 600.0)
    min_caja = pantalla_windows._normalizar_caja_region(500, 500, 505, 505)
    assert min_caja[2] - min_caja[0] >= 40.0
    assert min_caja[3] - min_caja[1] >= 40.0

    # 2) Ventana sensible (Bitwarden) siempre enmascarada también en ver_region
    monkeypatch.setattr(pantalla_windows, "ventana_activa_titulo", lambda: "Bitwarden - Vault")
    monkeypatch.setattr(pantalla_windows, "listar_ventanas_visibles", lambda _n=10: ["Bitwarden - Vault"])
    monkeypatch.setattr(pantalla_windows, "resolucion_pantalla", lambda: (1920, 1080))
    cap, caja_norm = pantalla_windows.capturar_region_jpeg(400, 300, 700, 600)
    assert caja_norm == (400, 300, 700, 600)
    assert "[protegida]" in cap.ventana_activa
    assert len(cap.jpeg_b64) > 50

    # 3) ver_region no contamina el detector A -> B -> A de GrafoEjecucion
    img_a = _jpeg_b64((20, 20, 20))
    img_b = _jpeg_b64((220, 220, 220))
    grafo = estado_tarea.GrafoEjecucion("copia el mensaje", anti_bucle=True)
    grafo.registrar_captura_inicial(img_a)
    r = grafo.registrar_paso(1, "ver_region", {"x1": 300, "y1": 200, "x2": 700, "y2": 600}, imagen_b64=img_b)
    assert r.delta == "OK"
    assert r.alerta_bucle is None


def test_zoom_post_clic_y_recorte_ventana_activa(monkeypatch: pytest.MonkeyPatch) -> None:
    # 1) Caja centrada en el clic y acotada en bordes
    x1, y1, x2, y2 = pantalla_windows.calcular_caja_alrededor_clic(
        500, 500, ancho_px=620, alto_px=460, resolucion=(1920, 1080)
    )
    assert x1 < 500 < x2
    assert y1 < 500 < y2
    bx1, by1, bx2, by2 = pantalla_windows.calcular_caja_alrededor_clic(
        10, 15, ancho_px=620, alto_px=460, resolucion=(1920, 1080)
    )
    assert bx1 == 0.0 and by1 == 0.0
    assert bx2 > 200.0 and by2 > 200.0

    # 2) capturar_ventana_activa_jpeg usa recorte si la ventana no está maximizada y fallback si sí lo está
    img = _jpeg_b64((40, 50, 60))
    cap_full = pantalla_windows.CapturaPantalla(
        jpeg_b64=img,
        ancho_real=1920,
        alto_real=1080,
        ancho_imagen=960,
        alto_imagen=540,
        ventana_activa="Bloc de notas",
        ventanas_abiertas=["Bloc de notas"],
    )
    cap_win = pantalla_windows.CapturaPantalla(
        jpeg_b64=img,
        ancho_real=1920,
        alto_real=1080,
        ancho_imagen=600,
        alto_imagen=400,
        ventana_activa="Bloc de notas",
        ventanas_abiertas=["Bloc de notas"],
    )
    monkeypatch.setattr(pantalla_windows, "ventana_activa_rect_norm", lambda: (100.0, 100.0, 600.0, 700.0))
    monkeypatch.setattr(
        pantalla_windows,
        "capturar_region_jpeg",
        lambda *_a, **_k: (cap_win, (100, 100, 600, 700)),
    )
    cap_res, caja_res = pantalla_windows.capturar_ventana_activa_jpeg()
    assert caja_res == (100, 100, 600, 700)
    assert cap_res.ancho_imagen == 600

    monkeypatch.setattr(pantalla_windows, "ventana_activa_rect_norm", lambda: None)
    monkeypatch.setattr(pantalla_windows, "capturar_pantalla_jpeg", lambda *_a, **_k: cap_full)
    cap_res2, caja_res2 = pantalla_windows.capturar_ventana_activa_jpeg()
    assert caja_res2 is None
    assert cap_res2.ancho_imagen == 960

