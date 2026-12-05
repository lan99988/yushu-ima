import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/install-workbuddy.py'
SPEC = importlib.util.spec_from_file_location('workbuddy_install', SCRIPT)
installer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(installer)


class WorkBuddyInstallerTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        self.config = self.base / 'mcp.json'
        self.skill = self.base / 'skills' / 'ima-cloud'
        self.arguments = [str(SCRIPT), '--url', 'https://site.invalid/bridge/v1/mcp',
                          '--service-token', 'fixture-service', '--bridge-token', 'fixture-bridge',
                          '--config', str(self.config), '--skills-dir', str(self.skill.parent)]

    def install(self, *flags):
        with patch.object(installer.sys, 'argv', [*self.arguments, *flags]):
            with contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
                installer.main()

    def test_invalid_config_leaves_installed_skill_in_place(self):
        self.skill.mkdir(parents=True)
        marker = self.skill / 'SKILL.md'
        marker.write_text('existing skill', encoding='utf-8')
        for invalid in ('{', '[]', '{"mcpServers":[]}'):
            with self.subTest(invalid=invalid):
                self.config.write_text(invalid, encoding='utf-8')
                with self.assertRaises(SystemExit):
                    self.install('--force')
                self.assertEqual(marker.read_text(encoding='utf-8'), 'existing skill')
                self.assertEqual(self.config.read_text(encoding='utf-8'), invalid)

    def test_bom_config_preserves_other_servers_and_original_backup(self):
        config = {'mcpServers': {'other': {'command': 'fixture'}}}
        before = json.dumps(config).encode('utf-8-sig')
        self.config.write_bytes(before)
        self.install()
        self.assertEqual(self.config.with_suffix('.json.bak').read_bytes(), before)
        servers = json.loads(self.config.read_text(encoding='utf-8'))['mcpServers']
        self.assertEqual(servers['other'], config['mcpServers']['other'])
        self.assertEqual(servers['yushu-ima']['args'][-1], 'stdio')
        self.assertTrue((self.skill / 'SKILL.md').is_file())

    def test_config_replace_failure_restores_prior_skill(self):
        self.skill.mkdir(parents=True)
        marker = self.skill / 'SKILL.md'
        marker.write_text('original', encoding='utf-8')
        self.config.write_text('{}', encoding='utf-8')
        with patch.object(Path, 'replace', side_effect=PermissionError(13, 'configuration in use')):
            with self.assertRaises(SystemExit):
                self.install('--force')
        self.assertEqual(marker.read_text(encoding='utf-8'), 'original')
        self.assertEqual(self.config.read_text(encoding='utf-8'), '{}')
