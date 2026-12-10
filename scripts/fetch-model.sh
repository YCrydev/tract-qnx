#!/bin/bash
# Download MobileNetV2 (ONNX model zoo, Apache-2.0) and the ImageNet labels
# into models/. The test picture is already in assets/.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p models
base=https://github.com/onnx/models/raw/main/validated/vision/classification
[ -s models/mobilenetv2-7.onnx ] || curl -fL -o models/mobilenetv2-7.onnx "$base/mobilenet/model/mobilenetv2-7.onnx"
[ -s models/synset.txt ] || curl -fL -o models/synset.txt "$base/synset.txt"
ls -l models
