# Optional ParkVision
Run from the repository root in a separate environment with `python -m pip install -r parkvision/requirements.txt`. Use a fixed overhead view of the entire lot you have permission to process.

`python -m parkvision.monitor --source lot.mp4 --slots lot.json` opens a local clip. Use `--source 0` for a webcam. Space plays or pauses. Left-click polygon vertices and press S to save a bay. C clears the draft. U removes the last bay. Right-click toggles an occupied bay in manual mode. Q exits. Slot coordinates use source pixels and must be redrawn when the view changes.

For automatic classification, supply your own licensed pretrained YOLOv8 COCO ONNX detection model via `--model detector.onnx` (640 square, standard 84-channel export). Red marks occupied bays. A detection is assigned by the point 70% down its box. Motorcycles use COCO class 3 with `--vehicle bike`. Validate accuracy under local lighting and occlusion before trusting counts.

To update demo inventory, pass `--hub ID` using the actual facility ID from the parking API. Press P to enable or disable five-second count pushes. The mapping must cover the declared capacity. Only counts leave the process. No recording, weights, video or webcam access is needed for the main application. Manual operation is also available in the Operator tab. Camera, video inference and model compatibility need on-site validation.
