---
inclusion: manual
---
# Plan del evento (Kirothon, sábado 19 de diciembre de 2026)

Mencionar con `#plan-evento` en el chat para decidir qué hacer o qué recortar.

## Horas reales
El evento va de 2:00 a 7:00 p. m., pero **la entrega cierra a las 5:30 p. m.** Cuenta el último commit de `main`
al momento de entregar. Las entregas abren a las 2:35 y se puede reenviar.

| Hora | Qué se hace |
| --- | --- |
| 2:00–2:30 | Repo público listo. Cada persona abre su spec, revisa `requirements.md` y completa `design.md` y `tasks.md` con Kiro |
| 2:30–4:00 | Construcción en paralelo con "Run task". El frontend trabaja con mocks |
| 3:15 | Punto de control: el frontend llama `/reconocer` real con una seña de prueba |
| 3:30 | Primera entrega (seguro) |
| 4:00–4:45 | Integración de punta a punta y datos de demo |
| 4:45 | Congelamiento: nada nuevo. Solo arreglos en modo Bug Fix |
| 4:45–5:15 | Marcar tareas Done, README «Cómo usamos Kiro», video de respaldo |
| 5:15–5:30 | Revisión final y entrega |
| 5:30–7:00 | Pitch si quedamos entre los 5 finalistas |

## Orden de recorte si no da el tiempo
1. Letras con movimiento y corrección con diccionario (ya fuera del MVP).
2. Practicar: dejar solo el puntaje, sin diagnóstico por parte.
3. Playground: dejar solo la acción `texto`.
4. Deletreo.
Conversar + Enseñar con "no conozco esta seña" nunca se recortan.

## Lista antes de entregar
- `git check-ignore .kiro` no imprime nada.
- Las tres specs tienen `requirements.md`, `design.md` y `tasks.md` con las tareas hechas en Done.
- README con «Cómo usamos Kiro»: specs, steering, hooks, skills, MCP y Powers.
- `mcp.json` sin claves; solo `${VARIABLE}`.
