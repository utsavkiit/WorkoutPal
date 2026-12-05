#!/usr/bin/env python3
"""Remove only old, verified WorkoutPal artifacts from /private/tmp.

Dry-run by default. Build entry points use --apply. Never follows symlinks or
removes source trees, the current output directory, or the two newest builds.
"""
import argparse
from datetime import timezone
from pathlib import Path
import plistlib
import shutil
import subprocess
import time

ALLOWED_BUILD_ENTRIES = {
    'Build', 'Logs', 'ModuleCache.noindex', 'CompilationCache.noindex',
    'SDKStatCaches.noindex', 'Index.noindex', 'SymbolCache.noindex',
    'SourcePackages', 'info.plist', '.DS_Store',
}


def candidates(root, keep=(), now=None, days=7):
    now = time.time() if now is None else now
    protected = {Path(p).resolve() for p in keep}
    builds, temporary = [], []
    for path in root.iterdir():
        if path.is_symlink() or path.resolve() in protected:
            continue
        lower = path.name.lower()
        if not lower.startswith(('workoutpal', 'workoutpal-')):
            continue
        if path.is_file():
            # Only disposable build/test logs; never arbitrary temp documents.
            if lower.startswith(('workoutpal-plans-', 'workoutpal-build-', 'workoutpal-e2e-')) and path.suffix == '.log':
                temporary.append((path.stat().st_mtime, path))
            continue
        if not path.is_dir():
            continue
        entries = list(path.iterdir())
        if any(p.is_symlink() for p in entries):
            continue
        if (path / 'Build').is_dir() and {p.name for p in entries} <= ALLOWED_BUILD_ENTRIES:
            try:
                with (path / 'info.plist').open('rb') as source:
                    info = plistlib.load(source)
                if not str(info.get('WorkspacePath', '')).endswith('/ios/WorkoutPal.xcworkspace'):
                    continue
                stamps = [p.stat().st_mtime for p in entries] + [path.stat().st_mtime]
                if info.get('LastAccessedDate'):
                    stamps.append(info['LastAccessedDate'].replace(tzinfo=timezone.utc).timestamp())
                builds.append((max(stamps), path))
            except (OSError, ValueError, TypeError, plistlib.InvalidFileException):
                continue
        elif lower.startswith(('workoutpal-ui-tests.', 'workoutpal-ui-performance.')) and entries and all(p.suffix == '.xcresult' for p in entries):
            temporary.append((max([path.stat().st_mtime] + [p.stat().st_mtime for p in entries]), path))
    # Preserve the two newest caches even when all caches are old.
    eligible = sorted(builds, key=lambda item: item[0], reverse=True)[2:] + temporary
    return [path for modified, path in eligible if now - modified > days * 86400]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true', help='Delete candidates; otherwise only list them')
    parser.add_argument('--keep', action='append', default=[], help='Protect an output path used by this build')
    args = parser.parse_args()
    processes = subprocess.run(['ps', '-axo', 'comm='], check=True, capture_output=True, text=True).stdout
    if any(Path(line.strip()).name == 'xcodebuild' for line in processes.splitlines()):
        print('Build cleanup skipped: Xcode build is running.')
        return
    root = Path('/private/tmp')
    if not root.is_dir():
        return
    selected = candidates(root, args.keep)
    for path in selected:
        print(('Removing ' if args.apply else 'Would remove ') + str(path))
        if args.apply:
            # Recheck shape immediately before removal, protecting against changed paths.
            if path not in candidates(root, args.keep):
                continue
            if path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink()
    print(f'Build cleanup: {len(selected)} old artifact(s) eligible; newest two build caches retained.')


if __name__ == '__main__':
    main()
