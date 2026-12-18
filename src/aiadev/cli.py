"""Entry point for the ``aiadev`` CLI."""
from __future__ import annotations

import click

from . import __version__
from .commands.doctor import doctor_command
from .commands.extension import extension_command
from .commands.init import init_command
from .commands.install import install_command
from .commands.lang import lang_command
from .commands.learn import learn_command
from .commands.manifests import manifests_command
from .commands.metrics import metrics_command
from .commands.next import next_command
from .commands.preflight import preflight_command
from .commands.review_package import review_package_command
from .commands.sync import sync_command
from .commands.tasks import tasks_command
from .commands.validate import validate_command


@click.group(help="AI-Augmented Developer CLI.")
@click.version_option(__version__, prog_name="aiadev")
def main() -> None:  # pragma: no cover — thin router
    """Top-level group; subcommands do the work."""


main.add_command(validate_command)
main.add_command(init_command)
main.add_command(install_command)
main.add_command(lang_command)
main.add_command(sync_command)
main.add_command(doctor_command)
main.add_command(extension_command)
main.add_command(preflight_command)
main.add_command(metrics_command)
main.add_command(next_command)
main.add_command(manifests_command)
main.add_command(learn_command)
main.add_command(tasks_command)
main.add_command(review_package_command)


if __name__ == "__main__":  # pragma: no cover
    main()
