"""Lexi Big: the portable inference core for PDFlexi's document AI.

The core holds the contract, the task handlers, the service and the backend
interface. It knows nothing about the machine it runs on: host adapters live in
``lexi_big.providers`` and inference backends live in ``lexi_big.backend``.
Importing this package imports nothing else.
"""

__version__ = "0.1.0"
