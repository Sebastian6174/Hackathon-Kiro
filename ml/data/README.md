# data/README.md

_Persona 2 · Backend Traductor · spec lsc-core_

Los datos crudos y extraídos **no se suben al repo** (`ml/data/*` está en `.gitignore`): son grabaciones de
personas reales y LSC50 no permite redistribuir versiones modificadas.

## Fuentes

| Dataset | Contenido | Fuente | Licencia | Uso en el proyecto |
| --- | --- | --- | --- | --- |
| LSC-54 (Universidad de La Sabana, 2025) | 54 señas: 11 colores, 33 frases de cortesía y números del 1 al 10. 22 participantes, 3 a 5 repeticiones | [Science Data Bank](https://doi.org/10.57760/sciencedb.25639) · [artículo](https://pmc.ncbi.nlm.nih.gov/articles/PMC12557509/) | El artículo es de acceso abierto con licencia Creative Commons. **Confirmar la licencia del dataset en Science Data Bank** | Videos originales (`RawVideos/*.zip`) → puntos con HolisticLandmarker. `datos.json` (54 GB, incluye aumentos ×45) no se usa por ahora |
| LSC70 (Universidad del Cauca, 2024) | 47 señas de 70 voluntarios en secuencias de 6 imágenes: alfabeto y números (LSC70AN), alfabeto de la mano (LSC70ANH) y palabras (LSC70W) | [Mendeley Data](https://data.mendeley.com/datasets/9ssyn8tff5/2) · [artículo](https://pmc.ncbi.nlm.nih.gov/articles/PMC11720433/) | Libre para investigación. **Confirmar la licencia exacta en Mendeley Data** | LSC70AN y LSC70W → codificador; LSC70AN → letras. LSC70ANH se omite |
| LSC50 (U. de los Andes y U. El Bosque, 2024) | 50 señas con personas que señan como lengua nativa y otras que no | [Figshare](https://doi.org/10.6084/m9.figshare.27383016) · [artículo](https://www.nature.com/articles/s41597-024-04172-5) | CC BY-NC-ND 4.0: sin uso comercial ni distribución de versiones modificadas | Pendiente |

## Estructura

```
ml/data/
├── procesados/<conjunto>/secuencias.jsonl   una línea por grabación: glosa, persona, dataset, origen, secuencia
├── procesados/<conjunto>/normalizadas_*.npz caché de la normalización (se regenera si cambia normalizer.py)
└── mediapipe/holistic_landmarker.task       el mismo modelo que usa el frontend
```

Las secuencias se guardan **crudas**, en el formato `Secuencia` del contrato. La normalización se hace al
cargar con `backend/lsc/normalizer.py`, así que un cambio en el normalizador no obliga a repetir la extracción.

## Comandos

```
python ml/extraer_puntos.py videos --entrada RUTA_VIDEOS_LSC54 --dataset lsc54 --max-por-sena 40
python ml/extraer_puntos_lsc70.py --entrada RUTA_LSC70
python ml/train_encoder.py --conjuntos lsc54,lsc70
python ml/evaluate.py --signs-held-out 15 --shots 5
python ml/train_letters.py
python ml/exportar_demo.py --conjunto lsc54 --n-glosas 20
python ml/verificar_modelos.py
```
