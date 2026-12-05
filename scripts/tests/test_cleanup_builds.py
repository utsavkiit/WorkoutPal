import importlib.util
import os
from pathlib import Path
import plistlib
import tempfile
import time
import unittest

spec = importlib.util.spec_from_file_location('cleanup', Path(__file__).parents[1] / 'cleanup-builds.py')
cleanup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cleanup)

class CleanupTests(unittest.TestCase):
    def test_only_old_verified_outputs_are_candidates(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            old = time.time() - 10 * 86400
            def build(name, stamp=old, extra=None):
                path = root / name
                path.mkdir()
                (path / 'Build').mkdir()
                with (path / 'info.plist').open('wb') as f:
                    plistlib.dump({'WorkspacePath':'/repo/ios/WorkoutPal.xcworkspace'}, f)
                if extra:
                    (path / extra).mkdir()
                for p in list(path.iterdir()) + [path]: os.utime(p, (stamp,stamp))
                return path
            obsolete = build('WorkoutPalOld')
            protected = build('WorkoutPalCurrent', old+1)
            build('WorkoutPalRecent1', time.time()-5)
            build('WorkoutPalRecent2', time.time())
            source = build('WorkoutPalSource', extra='src')
            link = root / 'WorkoutPalLink'
            link.symlink_to(obsolete, target_is_directory=True)
            ordinary = root / 'workoutpal-notes.txt'
            ordinary.write_text('Keep me')
            os.utime(ordinary,(old,old))
            log = root / 'workoutpal-plans-old.log'
            log.write_text('Disposable build log')
            os.utime(log,(old,old))
            self.assertEqual(set(cleanup.candidates(root,[protected])), {obsolete,log})
            self.assertTrue(source.exists())
            self.assertTrue(ordinary.exists())
            self.assertTrue(link.is_symlink())

    def test_retains_two_newest_even_when_old(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for i in range(2):
                path = root / f'WorkoutPal{i}'
                path.mkdir(); (path/'Build').mkdir()
                with (path/'info.plist').open('wb') as f: plistlib.dump({'WorkspacePath':'/repo/ios/WorkoutPal.xcworkspace'},f)
                for p in list(path.iterdir())+[path]: os.utime(p,(1,1))
            self.assertEqual(cleanup.candidates(root),[])

if __name__ == '__main__': unittest.main()
