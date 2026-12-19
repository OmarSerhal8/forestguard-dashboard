"""ForestGuard AI: IoT side of the system (shared by the live detector, the backend and firmware tooling).

Modules:
    esib_secrets - loads and validates the local ESIB LoRaWAN secrets file (kept outside the repository),
                and only ever displays masked values.
    payload_v2   - LoRaWAN payload v2 reference codec: EVENT/STATUS uplinks, COMMAND downlinks.
    serial_protocol - laptop <-> radio-node serial protocol v1 (frames with CRC-8, ACK/NAK).

Specifications: docs/interfaces/. Shared test vectors: contracts/vectors/.
The machine-learning package is ``forestguard`` and is unchanged by this package.
"""

__version__ = "0.1.0"
