"""Local OpenCV occupancy adapter for fixed cameras. Never saves frames."""

import argparse, json, time
from pathlib import Path
import cv2
import httpx
import numpy as np
from shapely.geometry import Point, Polygon


def detect(net, frame, classes):
    height, width = frame.shape[:2]
    side = max(height, width)
    pad = np.zeros((side, side, 3), dtype=np.uint8)
    pad[:height, :width] = frame
    net.setInput(cv2.dnn.blobFromImage(pad, 1 / 255, (640, 640), swapRB=True))
    rows = net.forward()[0]
    if rows.shape[0] == 84:
        rows = rows.T
    if rows.shape[1] != 84:
        raise ValueError(
            "Expected a COCO YOLOv8 detection export, 84 channels without integrated NMS"
        )
    boxes = []
    scores = []
    for row in rows:
        label = int(np.argmax(row[4:]))
        score = float(row[4 + label])
        if label not in classes or score < 0.45:
            continue
        x, y, w, h = row[:4] * side / 640
        boxes.append([int(x - w / 2), int(y - h / 2), int(w), int(h)])
        scores.append(score)
    return [
        boxes[i] for i in np.array(cv2.dnn.NMSBoxes(boxes, scores, 0.45, 0.5)).ravel()
    ]


def classify(slots, boxes):
    result = set()
    for x, y, w, h in boxes:
        pt = Point(x + w / 2, y + h * 0.7)
        for i, slot in enumerate(slots):
            if Polygon(slot).covers(pt):
                result.add(i)
                break
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", default="0", help="Camera number or local video path")
    ap.add_argument("--slots", default="slots.json")
    ap.add_argument("--model", help="Local YOLOv8 COCO .onnx export")
    ap.add_argument("--vehicle", choices=["car", "bike"], default="car")
    ap.add_argument(
        "--hub",
        type=int,
        help="Enable pushing complete-lot counts for this demo facility",
    )
    ap.add_argument("--api", default="http://127.0.0.1:8177")
    args = ap.parse_args()
    file = Path(args.slots)
    slots = json.loads(file.read_text()) if file.exists() else []
    capture = cv2.VideoCapture(
        int(args.source) if args.source.isdigit() else args.source
    )
    if not capture.isOpened():
        raise SystemExit("Cannot open input")
    net = cv2.dnn.readNetFromONNX(args.model) if args.model else None
    client = httpx.Client(
        base_url=args.api, headers={"x-role": "operator", "x-mode": "demo"}, timeout=3
    )
    if args.hub:
        r = client.get("/api/parking/" + str(args.hub))
        r.raise_for_status()
        expected = r.json()[args.vehicle]
    points = []
    manual = set()
    paused = True
    push = False
    last = 0

    def click(event, x, y, flags, param):
        if event == cv2.EVENT_LBUTTONDOWN:
            points.append([x, y])
        if event == cv2.EVENT_RBUTTONDOWN:
            for i, s in enumerate(slots):
                if Polygon(s).covers(Point(x, y)):
                    manual.symmetric_difference_update({i})

    cv2.namedWindow("ParkVision")
    cv2.setMouseCallback("ParkVision", click)
    ok, frame = capture.read()
    try:
        while ok:
            boxes = (
                detect(net, frame, {2, 5, 7} if args.vehicle == "car" else {3})
                if net
                else []
            )
            used = classify(slots, boxes) if net else manual
            view = frame.copy()
            for i, slot in enumerate(slots):
                cv2.polylines(
                    view,
                    [np.int32(slot)],
                    True,
                    (0, 0, 255) if i in used else (0, 210, 30),
                    3,
                )
            for x, y, w, h in boxes:
                cv2.rectangle(view, (x, y), (x + w, y + h), (0, 190, 255), 1)
            if points:
                cv2.polylines(view, [np.int32(points)], False, (255, 180, 0), 2)
            text = f"{len(used)}/{len(slots)} occupied | {len(boxes) if net else len(used)} vehicles | {'sync' if push else 'preview'}"
            cv2.putText(
                view, text, (15, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 170, 255), 2
            )
            cv2.imshow("ParkVision", view)
            if push and time.monotonic() - last >= 5:
                last = time.monotonic()
                if len(slots) != expected:
                    push = False
                    print("Map exactly the declared capacity before syncing")
                else:
                    res = client.patch(
                        "/api/operator/parking/" + str(args.hub),
                        json={"vehicle": args.vehicle, "occupied": len(used)},
                    )
                    if not res.is_success:
                        print(res.text)
                        push = False
            key = cv2.waitKey(33) & 255
            if key in (27, ord("q")):
                break
            if key == 32:
                paused = not paused
            if key == ord("c"):
                points.clear()
            if key == ord("s") and len(points) >= 3 and Polygon(points).is_valid:
                slots.append(points.copy())
                points.clear()
                file.write_text(json.dumps(slots))
                push = False
            if key == ord("u") and slots:
                slots.pop()
                manual.discard(len(slots))
                file.write_text(json.dumps(slots))
                push = False
            if key == ord("p") and args.hub:
                push = not push
            if not paused:
                ok, frame = capture.read()
    finally:
        capture.release()
        cv2.destroyAllWindows()
        client.close()


if __name__ == "__main__":
    main()
