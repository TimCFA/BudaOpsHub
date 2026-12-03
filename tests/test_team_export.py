"""Export the team list with each person's job level (Tim, Dec 3 2026:
"export our list of employees with the job level included"). Our Team's
button, team-extras.js apExportRows / apCsv."""
import json
import os
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


RUNNER = (
    "const fs=require('fs'),vm=require('vm');"
    "const c={apData:null,HC_ROLE_LABELS:{member:'Team Member',trainer:'Trainer',lead:'Team Lead',admin:'Admin Team',director:'Director'},"
    "hcKey:n=>String(n||'').trim().replace(/\\s+/g,' ').toLowerCase()};vm.createContext(c);"
    "const js=fs.readFileSync(process.argv[1],'utf8');"
    "vm.runInContext(js.slice(js.indexOf('const apLevelLabel'),js.indexOf('async function apCall'))+"
    "js.slice(js.indexOf('const AP_EXPORT_HEAD'),js.indexOf('async function apExportTeam')),c);"
    "const a=JSON.parse(process.argv[2]);c.args=a;"
    "const rows=vm.runInContext('apExportRows(args.people,args.profiles,n=>args.left.includes(n),h=>\"since \"+h)',c);"
    "process.stdout.write(JSON.stringify({rows,csv:vm.runInContext('apCsv',c)(rows)}));")


def run(people, profiles=(), left=()):
    out = subprocess.run(['node', '-e', RUNNER, os.path.join(ROOT, 'static', 'js', 'team-extras.js'),
                          json.dumps({'people': list(people), 'profiles': list(profiles), 'left': list(left)})],
                         capture_output=True, text=True, check=True).stdout
    return json.loads(out)


class TeamExportTest(unittest.TestCase):
    def test_rows_carry_the_level(self):
        got = run([
            {'name': 'Riley Sample', 'role': 'trainer', 'level': 'cert_trainer', 'levelSet': True},
            {'name': 'avery Example', 'role': 'member', 'level': 'member', 'levelSet': False},
            {'name': 'Casey Director', 'role': 'director', 'level': 'cert_director', 'levelSet': True},
            {'name': 'Gone Person', 'role': 'member', 'level': 'member', 'levelSet': False},
        ], profiles=[{'name': 'Riley  Sample', 'hireDate': '2024-05-01'}], left=['Gone Person'])
        self.assertEqual(got['rows'], [
            ['Name', 'Job level', 'Level set in Our Team', 'Hub role', 'Hire date', 'Time with us'],
            ['avery Example', 'Team Member', 'No', 'Team Member', '', ''],
            ['Casey Director', 'Certified Director', 'Yes', 'Director', '', ''],
            ['Riley Sample', 'Certified Trainer', 'Yes', 'Trainer', '2024-05-01', 'since 2024-05-01'],
        ])

    def test_csv_is_safe_for_a_spreadsheet(self):
        csv = run([{'name': '=HYPERLINK("x")', 'role': 'member', 'level': 'member'},
                   {'name': 'Ana, María', 'role': 'lead', 'level': 'lead', 'levelSet': True}])['csv']
        self.assertTrue(csv.startswith('﻿Name,Job level,'))
        self.assertIn('"Ana, María",Team Lead,Yes,Team Lead,,\r\n', csv)
        self.assertIn('"\'=HYPERLINK(""x"")",Team Member,No,Team Member,,\r\n', csv)

    def test_wiring(self):
        hc = read('static', 'js', 'headcount.js')
        self.assertIn('<button type="button" class="pf-btn" data-hc-export>Download</button>', read('static', 'js', 'profiles.js'))   # Profiles → Team (Dec 3 2026)
        self.assertIn("if(t.hasAttribute('data-hc-export')){ if(typeof apExportTeam === 'function') apExportTeam(); return; }", hc)
        te = read('static', 'js', 'team-extras.js')
        # Directors and the Admin Team only, and nothing private beyond Our Team's own list.
        self.assertIn("if(!hcAllowed()){ showToast('Directors and the Admin Team only.'); return; }", te)
        head = te[te.index('const AP_EXPORT_HEAD'):te.index('\n', te.index('const AP_EXPORT_HEAD'))]
        for private in ('Birthday', 'PIN', 'PTO', 'Points', 'Notes'):
            self.assertNotIn(private, head)


if __name__ == '__main__':
    unittest.main()
