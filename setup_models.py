from pathlib import Path
import hashlib
import shutil
import tarfile
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent
RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
MODELS = [
    ("vosk-model-small-ru-0.22/am/final.mdl",
     "https://alphacephei.com/vosk/models/vosk-model-small-ru-0.22.zip",
     "961D5FF98A17F4AA6DE69864D0AA71FA5BAC682301D2B5D17A3F24C5C99A46D4"),
    ("sherpa-onnx-pyannote-segmentation-3-0/model.onnx",
     RELEASES + "speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2",
     "24615EE884C897D9D2BA09BB4D30DA6BB1B15E685065962DB5B02E76E4996488"),
    ("speaker.onnx",
     RELEASES + "speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx",
     "CE2C5DB3FB2C438F1D58DE35577C951BC27EA0D41EF74968DE4A480A1A59E39B"),
]


def install(target, url, digest):
    if (ROOT / target).is_file():
        return
    print("Downloading", url)
    with tempfile.TemporaryDirectory(dir=ROOT) as folder:
        source = Path(folder) / "download"
        urllib.request.urlretrieve(url, source)
        with source.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest().upper() != digest:
                raise ValueError(f"Invalid checksum for {url}")
        if url.endswith(".zip"):
            with zipfile.ZipFile(source) as archive:
                archive.extractall(folder)
            name = Path(target).parts[0]
            shutil.copytree(Path(folder) / name, ROOT / name, dirs_exist_ok=True)
        elif url.endswith(".tar.bz2"):
            with tarfile.open(source) as archive:
                archive.extractall(folder, filter="data")
            (ROOT / target).parent.mkdir(exist_ok=True)
            (Path(folder) / target).replace(ROOT / target)
        else:
            source.replace(ROOT / target)
        if not (ROOT / target).is_file():
            raise FileNotFoundError(target)


if __name__ == "__main__":
    for model in MODELS:
        install(*model)
    print("Models ready")
