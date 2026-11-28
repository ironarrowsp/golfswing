import json
import math
import re
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from server import GolfSwingHandler, ROOT_DIR
from http.server import ThreadingHTTPServer


class SwingLabServerAndAssetsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), GolfSwingHandler)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def test_static_routes_and_mime_types(self) -> None:
        checks = [
            ("/", "text/html"),
            ("/manifest.json", "application/json"),
            ("/sw.js", "application/javascript"),
            ("/assets/icon.svg", "image/svg+xml"),
            ("/assets/pro/rory_dtl_driver.mp4", "video/mp4"),
            ("/assets/pro/rory_faceon_driver.mp4", "video/mp4"),
            ("/assets/pro/rory_dtl_iron.mp4", "video/mp4"),
            ("/assets/pro/rory_faceon_iron.mp4", "video/mp4"),
            ("/assets/pro/rory_dtl_driver_poses.json", "application/json"),
            ("/assets/pro/rory_faceon_driver_poses.json", "application/json"),
            ("/assets/pro/rory_dtl_iron_poses.json", "application/json"),
            ("/assets/pro/rory_faceon_iron_poses.json", "application/json"),
            ("/css/tokens.css", "text/css"),
            ("/js/main.js", "application/javascript"),
        ]
        for path, expected_mime in checks:
            with urllib.request.urlopen(f"{self.base_url}{path}") as resp:
                self.assertEqual(resp.status, 200, path)
                self.assertIn(expected_mime, resp.headers.get("Content-Type", ""), path)

    def test_range_request_partial_content(self) -> None:
        req = urllib.request.Request(
            f"{self.base_url}/index.html",
            headers={"Range": "bytes=0-63"},
        )
        with urllib.request.urlopen(req) as resp:
            self.assertEqual(resp.status, 206)
            data = resp.read()
            self.assertEqual(len(data), 64)
            self.assertTrue(resp.headers.get("Content-Range", "").startswith("bytes 0-63/"))

    def test_api_health_and_local_analyze_fallback(self) -> None:
        with urllib.request.urlopen(f"{self.base_url}/api/health") as resp:
            self.assertEqual(resp.status, 200)
            payload = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(payload["status"], "ok")

        req = urllib.request.Request(
            f"{self.base_url}/api/analyze",
            data=json.dumps({"angle": "dtl", "proTarget": "rory", "metrics": {}}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req) as resp:
            self.assertEqual(resp.status, 200)
            payload = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(payload["mode"], "local")

    def test_all_local_js_imports_and_html_assets_exist(self) -> None:
        html = (ROOT_DIR / "index.html").read_text(encoding="utf-8")
        for ref in re.findall(r'(?:src|href)="\./([^"]+)"', html):
            self.assertTrue((ROOT_DIR / ref).is_file(), f"Missing HTML asset: {ref}")

        js_files = list((ROOT_DIR / "js").rglob("*.js"))
        self.assertGreaterEqual(len(js_files), 14)
        for js_file in js_files:
            content = js_file.read_text(encoding="utf-8")
            for imp in re.findall(r"""from\s+['"](\.[^'"]+)['"]""", content):
                target = (js_file.parent / imp).resolve()
                self.assertTrue(target.is_file(), f"Broken import {imp} in {js_file}")

    def test_sw_shell_files_exist(self) -> None:
        sw_text = (ROOT_DIR / "sw.js").read_text(encoding="utf-8")
        assets = re.findall(r"'(\./[^']*)'", sw_text)
        self.assertGreaterEqual(len(assets), 20)
        for asset in assets:
            if asset == "./":
                continue
            self.assertTrue((ROOT_DIR / asset[2:]).is_file(), f"Missing SW shell asset: {asset}")

        manifest = json.loads((ROOT_DIR / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest.get("start_url"), "./")
        self.assertEqual(manifest.get("scope"), "./")
        for icon in manifest.get("icons", []):
            src = icon["src"]
            self.assertTrue(src.startswith("./"), f"Manifest icon should be relative: {src}")
            self.assertTrue((ROOT_DIR / src[2:]).is_file(), f"Missing manifest icon: {src}")

    def test_pro_reference_video_assets_exist(self) -> None:
        pro_js = (ROOT_DIR / "js/data/proSwings.js").read_text(encoding="utf-8")
        video_refs = re.findall(r"url:\s*'\./([^']+\.mp4)'", pro_js)
        self.assertGreaterEqual(len(video_refs), 1)
        for rel in video_refs:
            video_path = ROOT_DIR / rel
            self.assertTrue(video_path.is_file(), f"Missing pro reference video: {rel}")
            self.assertGreater(video_path.stat().st_size, 10_000, f"Pro reference video too small: {rel}")

    def test_pro_pose_tracks_exist_and_valid(self) -> None:
        pro_js = (ROOT_DIR / "js/data/proSwings.js").read_text(encoding="utf-8")
        pose_refs = re.findall(r"poseTrackUrl:\s*'\./([^']+\.json)'", pro_js)
        self.assertGreaterEqual(len(pose_refs), 4)
        for rel in pose_refs:
            pose_path = ROOT_DIR / rel
            self.assertTrue(pose_path.is_file(), f"Missing pose track: {rel}")
            data = json.loads(pose_path.read_text(encoding="utf-8"))
            self.assertGreaterEqual(len(data.get("frames", [])), 30, rel)
            first_joints = data["frames"][0]["joints"]
            for key in ("lShoulder", "rShoulder", "lElbow", "rElbow", "lWrist", "rWrist", "pelvis", "neck"):
                self.assertIn(key, first_joints, f"{rel} missing {key}")

    def test_geometry_aspect_correction_present(self) -> None:
        geom = (ROOT_DIR / "js/utils/geometry.js").read_text(encoding="utf-8")
        self.assertIn("calcAngle3Points(a, b, c, aspect = 1)", geom)
        self.assertIn("(a.x - b.x) * aspect", geom)
        # Verify 90-degree right angle math in 4:5 aspect space
        aspect = 0.8
        a = (0.5, 0.2)
        b = (0.5, 0.5)
        c = (0.8, 0.5)
        v1 = ((a[0] - b[0]) * aspect, a[1] - b[1])
        v2 = ((c[0] - b[0]) * aspect, c[1] - b[1])
        deg = math.degrees(math.acos((v1[0] * v2[0] + v1[1] * v2[1]) / (math.hypot(*v1) * math.hypot(*v2))))
        self.assertAlmostEqual(deg, 90.0, places=5)


if __name__ == "__main__":
    unittest.main()
