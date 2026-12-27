"""Export formats: each module has one ``export(entries) -> str``."""

from tinyledger.exporters import csv_export, json_export, markdown_export

EXPORTERS = {
    "csv": csv_export.export,
    "json": json_export.export,
    "markdown": markdown_export.export,
}
