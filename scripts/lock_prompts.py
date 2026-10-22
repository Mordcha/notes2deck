#!/usr/bin/env python3
"""Recompute the prompt hashes in api/_engine/prompts/manifest.json from the files the manifest names.

Run after every prompt edit, together with a version bump in manifest["versions"]."""
import hashlib, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, "api", "_engine", "prompts")


def read(name):
    with open(os.path.join(DIR, name), encoding="utf-8") as f:
        return f.read()


def sha(a, b):
    return hashlib.sha256((a + b).encode("utf-8")).hexdigest()


def main():
    path = os.path.join(DIR, "manifest.json")
    man = json.load(open(path, encoding="utf-8"))
    ver = man["versions"]
    out = {}
    for kind in ("basic", "cloze"):
        gen, rep, cov = ver[kind], ver[kind + "_repair"], ver[kind + "_cover"]
        system, user = read(gen + ".system.txt"), read(gen + ".user.txt")
        out[gen] = sha(system, user)
        out[rep] = sha(system + "\n\n" + read(rep + ".addon.txt"), read(rep + ".user.txt"))
        out[cov] = sha(system + "\n\n" + read(cov + ".addon.txt"), read(cov + ".user.txt"))
    man["prompts"] = out
    with open(path, "w", encoding="utf-8") as f:
        json.dump(man, f, indent=2)
        f.write("\n")
    for k, v in out.items():
        print(k, v)


if __name__ == "__main__":
    main()
