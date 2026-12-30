from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import hashlib, json
root = Path(__file__).resolve().parents[1]
files = ['package.json','package-lock.json','tsconfig.json','server.js','src/config.ts','src/app.ts','src/auth.ts','src/garmin.ts','src/workout.ts','src/worker.ts']
out = root / 'releases'
out.mkdir(exist_ok=True)
version = json.loads((root / 'package.json').read_text())['version']
release = out / f'workout-{version}.zip'
with ZipFile(release, 'w') as archive:
    for name in sorted(files):
        path = root / name
        assert path.resolve() == path
        content = path.read_bytes()
        assert not any(v in content for v in [b'PRIVATE KEY-----',b'onetimesecret',str(Path.home()).encode(),b'@users.noreply'])
        local = root / '.private/site.json'
        if local.exists():
            origin = json.loads(local.read_text())['origin']
            assert origin.split('://')[-1].encode() not in content
        archive.writestr(ZipInfo(name),content,compress_type=ZIP_DEFLATED)
print(release.name,hashlib.sha256(release.read_bytes()).hexdigest())
