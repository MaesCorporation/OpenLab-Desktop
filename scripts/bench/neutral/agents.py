"""OpenLab in Harbor (harborframework.com), next to the agents Harbor already has for Pi and OpenCode.

`harbor run -p <tasks> -a scripts.bench.neutral.agents:OpenLab …`: see scripts/bench/neutral/run.sh.
Nothing here helps OpenLab: it gets the words of the task, a folder and the address of the model, as the two others do.
"""

import shlex

from harbor.agents.installed.base import BaseInstalledAgent
from harbor.agents.installed.pi import Pi


class OpenLab(BaseInstalledAgent):
    @staticmethod
    def name() -> str:
        return "openlab"

    def get_version_command(self) -> str | None:
        return "node -p \"require('/opt/openlab/package.json').version\""

    async def install(self, environment) -> None:
        await self.exec_as_agent(environment, "test -f /opt/openlab/scripts/bench/one.mjs")

    async def run(self, instruction, environment, context) -> None:
        # Harbor alone counts the time, for the three programs alike.
        url = self._get_env("OPENAI_BASE_URL")
        await self.exec_as_agent(
            environment,
            f"node /opt/openlab/scripts/bench/one.mjs {shlex.quote(url)} \"$PWD\" - > /logs/agent/openlab.txt 2>&1",
            env={"DUEL_PROMPT": instruction, "DUEL_TURNS": "300", "DUEL_MINUTES": "600", "DUEL_MODEL": self.model_name},
        )

    def populate_context_post_run(self, context) -> None:
        pass


class PiReady(Pi):
    """Harbor's own Pi. The image already has it: only the installation, which needs Internet, is left out."""

    async def install(self, environment) -> None:
        self._version = await self._detect_version(environment)
