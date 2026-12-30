"""Slow steps that come out the same when what goes into them is the same, kept in .cache/ghent. A changed input, a changed line in this folder or a new shapely
means the step runs again. Delete the folder any time; it only costs the time to fill it."""
import functools
import glob
import hashlib
import os
import pickle

import shapely

HERE = os.path.dirname(os.path.abspath(__file__))
KEPT = os.path.join(HERE, "..", "..", ".cache", "ghent")


def _code():
    code = hashlib.sha256(f"{shapely.__version__} {shapely.geos_version}".encode())
    for path in sorted(glob.glob(os.path.join(HERE, "*.py"))):
        code.update(open(path, "rb").read())
    return code.digest()


def remember(step):
    @functools.wraps(step)
    def run(*args, **named):
        mark = hashlib.sha256(_code() + pickle.dumps((step.__name__, args, sorted(named.items())))).hexdigest()[:20]
        path = os.path.join(KEPT, f"{step.__name__}.{mark}")
        if os.path.exists(path):
            return pickle.load(open(path, "rb"))
        out = step(*args, **named)
        os.makedirs(KEPT, exist_ok=True)
        for old in glob.glob(os.path.join(KEPT, f"{step.__name__}.*")):
            os.remove(old)
        with open(path + "-", "wb") as f:
            pickle.dump(out, f)
        os.replace(path + "-", path)
        return out
    return run
