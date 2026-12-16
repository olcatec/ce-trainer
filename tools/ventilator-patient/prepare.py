"""Download CC0 inputs into the specified scratch directory. Python 3.11+."""

import sys
from hashlib import file_digest
from pathlib import Path
from urllib.request import urlretrieve
from zipfile import ZipFile

BASE = "https://raw.githubusercontent.com/makehumancommunity/mpfb2/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/"
PACK = "https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip"
WORK = Path(sys.argv[1]).resolve()
WORK.mkdir(exist_ok=True, parents=True)


def fetch(name, url, sha):
    path = WORK / name
    if not path.exists():
        urlretrieve(url, path)
    with path.open("rb") as f:
        actual = file_digest(f, "sha256").hexdigest()
    if actual != sha:
        raise ValueError(f"{name}: SHA-256 {actual}, expected {sha}")
    return path


for row in (
    Path(__file__).with_name("inputs.sha256").read_text(encoding="ascii").splitlines()
):
    sha, name = row.split()
    if name == "system.zip":
        pack = fetch(name, PACK, sha)
        with ZipFile(pack) as archive:
            for item in archive.namelist():
                if item.startswith(
                    (
                        "hair/short02/",
                        "hair/short03/",
                        "eyebrows/eyebrow002/",
                        "skins/middleage_asian_",
                    )
                ):
                    archive.extract(item, WORK)
    elif name == "base.obj":
        fetch(name, BASE + "3dobjs/" + name, sha)
    else:
        directory = (
            "macrodetails/" if name.startswith("asian-") else "expression/units/asian/"
        )
        fetch(
            name,
            BASE + "targets/" + directory + name.removesuffix(".gz") + ".target.gz",
            sha,
        )
