from pathlib import Path
import shutil
p = Path.home() / 'ForestGuard_AI_Model/src/forestguard_iot/live/sources.py'
old = p.read_text()
new = old.replace('sr: int | None = 16000', 'sr: int | None = 48000').replace('channels=1', 'channels=2')
assert 'sr: int | None = 48000' in new and new.count('channels=2') >= 2
assert 'indata[:, 0].copy()' in new
backup = p.with_suffix('.py.fg-backup')
if not backup.exists(): shutil.copy2(p, backup)
if old != new: p.write_text(new)
print('INMP441 capture configured: two channels at 48000 Hz, left channel only')
