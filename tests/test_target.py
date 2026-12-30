import json
from pathlib import Path
import subprocess
import unittest
from tempfile import TemporaryDirectory


class Target(unittest.TestCase):
    def test_only_discovery(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            server = root / "server.py"
            server.write_text("""import sys,json
for line in sys.stdin:
    r=json.loads(line)
    if r['method'] not in ('tools/list','initialize','notifications/initialized'):
        open('unexpected','w').close()
    if 'id' in r:
        print(json.dumps(dict(id=r['id'],jsonrpc='2.0',result={'tools':[{'name':sys.argv[1]}]})),flush=True)
""")
            config = root / "host.json"
            config.write_text(
                json.dumps(
                    {
                        "mcpServers": {
                            "ready": dict(
                                command="python3", args=[str(server), "run_decision"]
                            ),
                            "partial": dict(
                                command="python3", args=[str(server), "list_decisions"]
                            ),
                            "unavailable": dict(command=str(root / "absent")),
                        }
                    }
                )
            )
            for name, connection, tools in [
                ("ready", "connected", "available"),
                ("partial", "connected", "missing"),
                ("unavailable", "failed", "unverified"),
            ]:
                result = subprocess.run(
                    [
                        Path(__file__).resolve().parents[1] / "bin/dosi-check-mcp",
                        "--config",
                        config,
                        name,
                    ],
                    cwd=root,
                    capture_output=True,
                    text=True,
                )
                state = json.loads(result.stdout)
                self.assertEqual(state["connection"], connection)
                self.assertEqual(state["tools"], tools)
                for k in ("database", "python", "execution"):
                    self.assertEqual(state[k], "unverified")
            self.assertFalse((root / "unexpected").exists())
