# /// script
# requires-python = ">=3.11"
# dependencies = ["selenium==4.55.0"]
# ///
"""Smoke-test the local build or published application in a temporary Firefox profile."""

import argparse
import csv
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import Select, WebDriverWait


def check_field(file, data):
    """Independent vector sum at scattered points across the exported raster."""
    star, *planets = data["state"]["rows"]

    def gravity(vector):
        norm3 = math.hypot(*vector) ** 3
        return [c / norm3 for c in vector]

    checked = 0
    with file.open() as stream:
        rows = csv.DictReader(stream)
        for index, point in enumerate(rows):
            if index % 1009:
                continue
            x = [float(point["x_au"]), float(point["y_au"]), 0]
            assert float(point["epoch_yr"]) == data["state"]["epoch"]
            force = [0.0, 0.0, 0.0]
            for p in planets:
                r = [p[j] - star[j] for j in (1, 2, 3)]
                direct = gravity([r[j] - x[j] for j in range(3)])
                indirect = gravity(r)
                for j in range(3):
                    force[j] += p[0] * (direct[j] - indirect[j])
            expected = math.hypot(*force) * math.hypot(*x) ** 2 / star[0]
            actual = float(point["perturbation_ratio"])
            assert math.isclose(actual, expected, abs_tol=1e-10, rel_tol=1e-3), (
                expected,
                actual,
            )
            checked += 1
    assert checked > 50
    print(f"Field grid agrees with the Python force sum at {checked} cells.")


def check(driver, url, directory, gpu):
    wait = WebDriverWait(driver, 20, poll_frequency=0.1)

    def element(name):
        return driver.find_element(By.ID, name)

    def click(name):
        element(name).click()

    def choose(name, value):
        Select(element(name)).select_by_value(value)

    def wait_run(name):
        wait.until(
            lambda _: (
                element("title").text == name
                and element("status").text.startswith("Completed")
            )
        )
        assert not element("notice").is_displayed(), element("notice").text

    def viewport(width):
        driver.browsing_context.set_viewport(
            driver.current_window_handle, {"width": width, "height": 830}
        )

    def download(name, suffix):
        click(name)
        file = directory / ("accreto-lab-" + suffix)
        wait.until(
            lambda _: (
                file.exists()
                and file.stat().st_size > 0
                and not list(directory.glob("*.part"))
            )
        )
        return file

    errors = []
    driver.script.add_javascript_error_handler(lambda error: errors.append(error.text))
    viewport(1340)
    driver.get(url)
    wait_run("Warm Jupiter")
    engine = wait.until(lambda _: element("engine").text)
    print(element("revision").text, engine, element("status").text)
    assert engine == "WebGPU · f32" if gpu else engine in ("CPU · f64", "WebGPU · f32")
    assert "h/2" in element("metrics").text
    assert "19,698 base steps" in element("step").text
    choose("planet", "2")
    choose("quantity", "a")
    click("rewind")
    assert element("axis").text == "0.89"
    assert element("clock").text == "0 / 24 yr"
    click("play")
    wait.until(lambda _: not element("clock").text.startswith("0 /"))
    click("play")
    click("field")
    assert not element("heat").is_displayed()
    click("field")
    click("edit")
    mass = driver.find_element(
        By.CSS_SELECTOR, '#rows input[aria-label="Earth masses"]'
    )
    mass.clear()
    mass.send_keys("152")
    driver.find_element(By.CSS_SELECTOR, "#editForm .primary").click()
    wait_run("Custom system")
    assert "152" in element("bodies").text
    choose("preset", "kepler")
    wait_run("Kepler control")
    click("refine")
    click("run")
    wait.until(lambda _: "h/2" not in element("metrics").text)
    click("refine")
    choose("preset", "accreto")
    wait_run("Accreto 183000265")
    assert "64.532" in element("provenance").text
    assert "125 bodies" in element("provenance").text
    element("scrub").send_keys(Keys.ARROW_LEFT)
    wait.until(lambda _: element("saveField").is_enabled())
    click("export")
    checkpoint = download("saveFrame", "checkpoint.json")
    data = json.loads(checkpoint.read_text())
    epoch = data["state"]["epoch"]
    assert 0 < epoch < 2
    assert data["state"]["source"]["omitted"] == 125
    check_field(download("saveField", "field.csv"), data)
    run = json.loads(download("saveRun", "experiment.json").read_text())
    assert run["state"]["epoch"] == 0 and run["settings"]["compare"]
    with download("saveData", "series.csv").open() as file:
        first = next(csv.DictReader(file))
        assert first["source"] == "accreto" and first["run_yr"] == "0"
    driver.find_element(By.CSS_SELECTOR, "#exports .close").click()
    element("file").send_keys(str(checkpoint))
    wait.until(lambda _: element("sourceTag").text == "Checkpoint")
    assert (
        "64.532" in element("provenance").text
        and "4.5917" in element("provenance").text
    )
    for width in (320, 390, 768, 1024, 1440):
        viewport(width)
        wait.until(lambda _: driver.execute_script("return innerWidth") == width)
        assert driver.execute_script(
            "return document.documentElement.scrollWidth <= innerWidth"
        ), width
    assert not errors, errors
    print(
        "Playback, editing, comparison, exports, restart provenance and viewport checks passed."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("url", nargs="?", default="http://127.0.0.1:8789/")
    parser.add_argument("--headless", action="store_true")
    parser.add_argument(
        "--gpu", action="store_true", help="Require WebGPU and its f64 spot checks"
    )
    args = parser.parse_args()
    options = webdriver.FirefoxOptions()
    options.enable_bidi = True
    if args.headless:
        options.add_argument("-headless")
    with TemporaryDirectory() as downloads:
        options.set_preference("browser.download.folderList", 2)
        options.set_preference("browser.download.dir", downloads)
        options.set_preference(
            "browser.helperApps.neverAsk.saveToDisk", "application/json,text/csv"
        )
        with webdriver.Firefox(options=options) as firefox:
            check(firefox, args.url, Path(downloads), args.gpu)
