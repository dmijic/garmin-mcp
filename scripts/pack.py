from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import hashlib, json, io
root = Path(__file__).resolve().parents[1]
files = ['LICENSE','package.json','package-lock.json','tsconfig.json','server.js','src/config.ts','src/app.ts','src/auth.ts','src/garmin.ts','src/workout.ts','src/worker.ts','src/api.ts','src/common.ts','src/routes.ts','src/fit.ts','src/wellness.ts','src/activities.ts','src/coaching.ts','src/reads.ts','src/decoder.ts','src/plans.ts','src/watch.ts']
out = root / 'releases'
out.mkdir(exist_ok=True)
version = json.loads((root / 'package.json').read_text())['version']
release = out / f'garmin-mcp-{version}.zip'
bundle = io.BytesIO()
with ZipFile(bundle, 'w') as archive:
    for name in sorted(files):
        path = root / name
        if path.resolve() != path: raise ValueError("unexpected symlink")
        content = path.read_bytes()
        if any(v in content for v in [b'PRIVATE KEY-----',b'onetimesecret',str(Path.home()).encode(),b'@users.noreply']): raise ValueError('unsafe package content')
        local = root / '.private/site.json'
        if local.exists():
            origin = json.loads(local.read_text())['origin']
            if origin.split('://')[-1].encode() in content: raise ValueError('private origin')
        archive.writestr(ZipInfo(name),content,compress_type=ZIP_DEFLATED)
with ZipFile(bundle) as archive:
    if archive.testzip() or archive.namelist() != sorted(files): raise ValueError("invalid bundle")
release.write_bytes(bundle.getvalue())
print(release.name,hashlib.sha256(release.read_bytes()).hexdigest())
