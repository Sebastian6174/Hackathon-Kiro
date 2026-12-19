# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 3. Arquitectura del codificador GRU. La carga backend/lsc/encoder.py; la entrena ml/train_encoder.py.
from __future__ import annotations

import torch
from torch import nn
from torch.nn import functional as F

from backend.lsc.normalizer import DIM_CUADRO

DIM_SALIDA = 128


class CodificadorGRU(nn.Module):
    """(lote, T, 164) → (lote, 128) con norma L2 = 1."""

    def __init__(self, entrada: int = DIM_CUADRO, oculto: int = 128, capas: int = 2, dropout: float = 0.1) -> None:
        super().__init__()
        self.gru = nn.GRU(
            entrada, oculto, num_layers=capas, batch_first=True, bidirectional=True, dropout=dropout
        )
        self.proyeccion = nn.Linear(2 * oculto, DIM_SALIDA)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        salida, _ = self.gru(x)
        return F.normalize(self.proyeccion(salida.mean(dim=1)), dim=-1)
