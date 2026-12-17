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


def check(driver, url, directory, gpu, long_run):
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

    def close_export():
        driver.find_element(By.CSS_SELECTOR, "#exports .close").click()

    def change(field, value):
        element(field).clear()
        element(field).send_keys(str(value))

    def wait_outcome(label):
        wait.until(
            lambda _: label in element("outcome").text and element("run").is_enabled()
        )

    def assert_widths():
        for width in (320, 390, 768, 1024, 1440):
            viewport(width)
            wait.until(lambda _: driver.execute_script("return innerWidth") == width)
            dimensions = driver.execute_script("""
                const page = document.documentElement;
                const buttons = [...document.querySelectorAll('nav button')];
                return { width: page.clientWidth, content: page.scrollWidth,
                         actions: buttons.map(b => b.getBoundingClientRect().right) };
            """)
            assert dimensions["content"] <= dimensions["width"], (width, dimensions)
            assert max(dimensions["actions"]) <= dimensions["width"], (
                width,
                dimensions,
            )

    def collect(name, suffix):
        file = directory / ("accreto-lab-" + suffix)
        if file.exists():
            file.rename(
                directory / ("previous-" + str(len(list(directory.iterdir()))) + suffix)
            )
        return download(name, suffix)

    assert_widths()
    choose("preset", "flyby")
    wait_run("Close flyby")
    assert (
        "1.0695" in element("bodies").text and "0.00013938" in element("interpret").text
    )
    assert "adaptive" in Select(element("solver")).first_selected_option.text
    click("inspect")
    assert "Relative motion" in element("mapTitle").text
    assert element("clock").text.startswith("0.0947344")
    assert not element("heat").is_displayed()
    click("rewind")
    origin = element("clock").text
    assert not origin.startswith("0 /")
    click("play")
    wait.until(lambda _: element("clock").text != origin)
    click("play")
    assert_widths()
    click("return")
    assert element("heat").is_displayed()
    choose("solver", "fixed")
    change("resolution", 128)
    assert element("pending").is_displayed()
    click("run")
    wait.until(lambda _: "Unresolved" in element("notice").text)
    assert (
        "Previous" in element("status").text
        and element("solver").get_attribute("value") == "adaptive"
    )
    driver.find_element(By.CSS_SELECTOR, "#accuracy summary").click()
    change("stopAU", 0.001)
    click("run")
    wait_outcome("Separation limit")
    assert "0.001 AU apart" in element("interpret").text
    change("stopAU", 0.1)
    click("run")
    wait.until(lambda _: "start at or inside" in element("notice").text)
    assert element("stopAU").get_attribute("value") == "0.001"
    driver.find_element(By.CSS_SELECTOR, "#accuracy summary").click()
    choose("preset", "contact")
    wait_outcome("First contact")
    assert "1.0705" in element("bodies").text
    assert "0.09400253" in element("clock").text
    assert (
        "Stopped" in element("status").text
        and "0.5 yr integrated" not in element("status").text
    )
    driver.find_element(By.CSS_SELECTOR, "#report summary").click()
    assert "Stop time difference" in element("details").text
    assert "Speed difference" in element("details").text
    click("inspect")
    assert_widths()
    driver.find_element(By.CSS_SELECTOR, "#report summary").click()
    click("export")
    assert not element("saveFrame").is_enabled()
    terminal = json.loads(collect("saveRun", "experiment.json").read_text())
    assert terminal["summary"]["base"]["stop"]["kind"] == "contact"
    assert terminal["summary"]["refined"]["stop"]["kind"] == "contact"
    assert terminal["settings"]["years"] == 0.5
    delta = terminal["summary"]["eventDifference"]
    assert delta["matched"] and delta["time"] < 1e-10 and delta["kind"] == "contact"
    with collect("saveData", "series.csv").open() as file:
        rows = list(csv.DictReader(file))
    assert {r["resolution"] for r in rows if r["stop"] == "contact"} == {
        "base",
        "refined",
    }
    t = terminal["summary"]["integratedYears"]
    assert t == max(float(r["run_yr"]) for r in rows if r["resolution"] == "base")
    assert all(r["dt_yr"] == "" for r in rows)
    close_export()
    click("return")
    element("scrub").send_keys(Keys.ARROW_LEFT)
    click("export")
    pre = collect("saveFrame", "checkpoint.json")
    close_export()
    element("file").send_keys(str(pre))
    wait.until(lambda _: element("sourceTag").text == "Checkpoint")
    wait_outcome("First contact")
    epoch = json.loads(pre.read_text())["state"]["epoch"]
    assert math.isclose(
        float(element("clock").text.split()[0]) + epoch, t, abs_tol=1e-9
    )
    print(
        "Flyby inspection, invalid settings, contact, threshold, export and adaptive restart passed."
    )
    choose("preset", "migration")
    wait_run("Fogg–Nelson · Type II")
    assert "4.56862 AU" in element("outcome").text
    assert "Energy residual" in element("energyLabel").text
    assert "Sparse playback" in element("sampling").text
    assert_widths()
    click("disk")
    assert "4803 bodies" in element("diskStats").text
    assert "4,728" in element("diskPreview").text
    initial = element("diskStats").text
    change("seed", 42)
    assert not element("saveDisk").is_enabled()
    click("redraw")
    assert initial != element("diskStats").text
    with collect("saveDisk", "disk-42.csv").open() as file:
        rows = list(csv.DictReader(file))
    assert len(rows) == 4803 and rows[-1]["used_super_total"] == "4728"
    assert math.isclose(sum(float(row["m_ME"]) for row in rows), 24.81)
    assert sum(float(row["a_AU"]) < 2.7 for row in rows) == 3402
    change("seed", 2005)
    click("redraw")
    assert element("diskStats").text == initial
    viewport(390)
    assert driver.execute_script(
        "const d=document.getElementById('diskPreview');return d.scrollWidth<=d.clientWidth"
    )
    viewport(1340)
    driver.find_element(By.CSS_SELECTOR, "#diskPreview .close").click()
    print("Seed replay, disk counts, mass, CSV and mobile dialog passed.")
    click("fullPath")
    wait.until(lambda _: element("cancel").is_displayed())
    click("cancel")
    assert element("years").get_attribute("value") == "20000"
    assert "4.56862 AU" in element("outcome").text
    click("drive")
    change("years", 100)
    click("run")
    wait.until(lambda _: "Gravity only" in element("interpret").text)
    assert (
        element("axis").text == "5" and "Relative energy" in element("energyLabel").text
    )
    click("drive")
    if long_run:
        click("fullPath")
        WebDriverWait(driver, 150).until(
            lambda _: "Reached the 0.1 AU" in element("interpret").text
        )
        assert element("axis").text == "0.1"
        assert "157553" in element("status").text
        click("export")
        full = json.loads(collect("saveRun", "experiment.json").read_text())
        assert abs(full["summary"]["integratedYears"] - 157553.1085) < 0.001
        assert full["summary"]["energy"] < 1e-7
        close_export()
        print("Full 5 to 0.1 AU migration passed at both resolutions.")
    choose("preset", "embryo")
    wait_run("Giant and embryo")
    assert "reduced system" in element("interpret").text
    click("export")
    with collect("saveData", "series.csv").open() as file:
        data = list(csv.DictReader(file))
    assert float(data[-1]["work"]) < 0 and abs(float(data[-1]["dE_absE0"])) < 1e-9
    assert data[-1]["integrator"] == "adaptive" and data[-1]["body"] == "Embryo"
    assert "Eq. 6" in data[-1]["force"]
    close_export()
    click("methods")
    assert "Fogg" in element("guide").text and "tolerance" in element("guide").text
    driver.find_element(By.CSS_SELECTOR, "#guide .close").click()
    print(
        "Type II controls, cancellation, energy accounting and force metadata passed."
    )
    click("studyLink")
    wait.until(lambda _: element("status").text == "Complete")
    assert "Statistical growth" in element("chartTitle").text
    assert "no orbits integrated" in element("context").text
    assert "23.93" in element("summary").text
    assert len(driver.find_elements(By.CSS_SELECTOR, "#results tr")) == 10
    click("differences")
    assert "+9.33" in element("results").text
    with collect("saveResults", "table2.csv").open() as source:
        comparison = list(csv.DictReader(source))
    assert len(comparison) == 6 and comparison[-1]["scenario"] == "V"
    assert comparison[0]["delta_solid_ME"] == ""
    assert abs(float(comparison[-1]["delta_solid_ME"]) - 9.33) < 1e-8
    with collect("saveEvents", "disk-transfers.csv").open() as source:
        log = list(csv.DictReader(source))
    assert len(log) == 4446 and len({row["absorbed_id"] for row in log}) == 4446
    assert (
        abs(
            sum(float(row["mass_ME"]) for row in log if row["receiver_id"] == "0")
            - 0.88
        )
        < 1e-8
    )
    for width in (320, 390, 768, 960, 1330):
        viewport(width)
        wait.until(lambda _: driver.execute_script("return innerWidth") == width)
        assert driver.execute_script(
            "return document.documentElement.scrollWidth<=document.documentElement.clientWidth"
        )
    choose("method", "direct")
    assert element("solver").get_property("value") == "hybrid"
    choose("search", "gpu")
    change("target", 0.05)
    click("run")
    wait.until(lambda _: element("status").text == "Complete")
    assert "0.05 orbital yr" in element("context").text
    assert "4,728" in element("ledger").text
    assert "—" in element("results").text
    cp = collect("saveState", "disk-checkpoint.json")
    state = json.loads(cp.read_text())
    assert len(state["rows"]) == 48030 and state["snapshot"]["years"] == 0.05
    assert state["settings"]["solver"] == "hybrid"
    print("Encounter backend", state["search"], flush=True)
    if gpu:
        assert state["search"]["backend"] == "WebGPU"
        assert state["search"]["gpuSteps"] == 3
    click("reset")
    choose("search", "cpu")
    change("target", 0.05)
    click("run")
    wait.until(lambda _: element("status").text == "Complete")
    cpu = json.loads(collect("saveState", "disk-checkpoint.json").read_text())
    assert cpu["search"]["backend"] == "CPU"
    assert cpu["rows"] == state["rows"] and cpu["events"] == state["events"]
    click("reset")
    choose("solver", "shared")
    assert not element("search").is_displayed()
    change("target", 0.01)
    click("run")
    wait.until(lambda _: element("status").text == "Complete")
    assert "Shared adaptive" in element("compute").text
    cp = directory / "hybrid.json"
    cp.write_text(json.dumps(state))
    click("reset")
    element("file").send_keys(str(cp))
    wait.until(lambda _: element("status").text == "Checkpoint loaded")
    assert not element("drag").is_enabled()
    assert not element("solver").is_enabled()
    assert element("solver").get_property("value") == "hybrid"
    choose("search", "auto")
    change("target", 5)
    click("run")
    wait.until(lambda _: "Running" in element("status").text)
    click("pause")
    wait.until(lambda _: element("status").text == "Paused")
    saved = json.loads(collect("saveState", "disk-checkpoint.json").read_text())
    assert 0.05 <= saved["snapshot"]["years"] < 5
    assert saved["history"][0]["years"] == 0
    click("reset")
    state["rows"][2] *= 2
    bad = directory / "invalid.json"
    bad.write_text(json.dumps(state))
    element("file").send_keys(str(bad))
    wait.until(lambda _: element("warning").is_displayed())
    assert element("status").text == "Ready"
    print(
        "Table 2, signed differences, event ledger, direct integration, checkpoint, pause and invalid data passed."
    )
    click("scenario")
    wait.until(lambda _: element("status").text == "Scenario I loaded")
    assert "100,000 orbital yr" in element("context").text
    assert "Native Rust" in element("compute").text
    assert not element("warning").is_displayed()
    with collect("saveResults", "table2.csv").open() as source:
        samples = list(csv.DictReader(source))
    final = samples[-1]
    assert (
        len(samples) == 1001 and final["years"] == "100000" and final["scenario"] == "I"
    )
    assert not any(r["scenario"] for r in samples[:-1])
    for key, ref in zip(
        (
            "solid_ME",
            "largest_ME",
            "protoplanets",
            "super_planetesimals",
            "protoplanet_mass_fraction",
        ),
        (24.4, 0.22, 56, 3863, 0.20),
    ):
        assert abs(float(final[key]) - ref - float(final["delta_" + key])) < 1e-10
    scenario = json.loads(collect("saveState", "disk-checkpoint.json").read_text())
    assert len(scenario["rows"]) // 10 + len(scenario["events"]) // 8 == 4803
    assert scenario["settings"]["solver"] == "hybrid"
    assert abs(scenario["snapshot"]["balance"]) < 1e-9
    assert scenario["snapshot"]["years"] == 100000
    change("target", 100000.01)
    click("run")
    wait.until(lambda _: element("status").text == "Complete")
    assert "100,000.01 orbital yr" in element("context").text
    print(
        "Scenario I, signed CSV differences, population and native-to-browser continuation passed."
    )

    def chart(name, title):
        driver.find_element(By.CSS_SELECTOR, f'[data-view="{name}"]').click()
        wait.until(
            lambda _: (
                element("notice").is_displayed()
                or (
                    element("figureTitle").is_displayed()
                    and title in element("figureTitle").text
                )
            )
        )
        assert not element("notice").is_displayed(), element("notice").text
        assert driver.find_element(By.CSS_SELECTOR, "#figure svg").is_displayed()

    assert len(state["initialRows"]) == 48030
    assert state["profiles"][-1]["years"] == 0.05
    assert saved["profiles"][-1]["years"] == saved["snapshot"]["years"]
    click("analyze")
    wait.until(lambda _: "mass history" in element("figureTitle").text)
    assert "100,000.01 yr" in element("settings").text
    chart("profiles", "Surface density")
    assert element("time").text == "100,000.01 yr"
    element("epoch").send_keys(Keys.HOME)
    assert element("time").text == "0 yr"
    legacy = directory / "legacy.json"
    legacy.write_text(
        json.dumps(
            {k: v for k, v in scenario.items() if k not in ("profiles", "initialRows")}
        )
    )
    element("local").send_keys(str(legacy))
    wait.until(lambda _: "mass history" in element("figureTitle").text)
    chart("profiles", "Surface density")
    assert not element("timeline").is_displayed()
    assert "Only the final state" in element("context").text
    chart("ensemble", "by initial seed")
    assert "10 independent seeds" in element("context").text
    assert "24.4" in element("numbers").text
    assert_widths()
    choose("measure", "cores")
    assert "Protoplanets" in element("figureTitle").text
    with collect("download", "runs.csv").open() as source:
        runs = list(csv.DictReader(source))
    assert len(runs) == 18 and [r["cap_days"] for r in runs].count("2") == 3
    with collect("stats", "statistics.csv").open() as source:
        stats = list(csv.DictReader(source))
    assert (
        len(stats) == 25
        and sum(s["statistic"] == "fine_minus_coarse" for s in stats) == 10
    )
    svg = collect("vector", "ensemble-cores.svg").read_text()
    assert (
        "Protoplanets by initial seed" in svg
        and "NaN" not in svg
        and "Infinity" not in svg
    )
    driver.find_element(By.CSS_SELECTOR, "#details td button").click()
    wait.until(lambda _: "mass history" in element("figureTitle").text)
    assert element("disk").get_property("value") == "2005-8"
    choose("disk", "2006-2")
    wait.until(lambda _: "run=2006-2" in driver.current_url)
    assert_widths()
    record = collect("json", "2006-2d-100000yr.json")
    checkpoint = json.loads(record.read_text())
    assert len(checkpoint["profiles"]) == 101
    assert len(checkpoint["initialRows"]) == 48030
    body = element("measure").get_property("value")
    with collect("download", f"2006-2d-100000yr-body-{body}.csv").open() as source:
        transfers = list(csv.DictReader(source))
    assert transfers and all(float(t["yr"]) <= 100000 for t in transfers)
    chart("profiles", "Surface density")
    assert_widths()
    element("epoch").send_keys(Keys.HOME)
    assert element("time").text == "0 yr"
    choose("measure", "eccentricity")
    choose("measure", "inclination")
    with collect("download", "2006-2d-100000yr-inclination.csv").open() as source:
        hist = list(csv.DictReader(source))
    assert len(hist) == 101 * 2 * 31 and sum(int(x["count"]) for x in hist[:62]) == 4803
    chart("budget", "Energy")
    for v in ["1", "2", "3", "mass", "sink"]:
        choose("measure", v)
    assert "Closest sampled approach" in element("figureTitle").text
    with collect("download", "2006-2d-100000yr-budgets.csv").open() as source:
        budgets = list(csv.DictReader(source))
    assert len(budgets) == 101 and abs(float(budgets[-1]["residual_ME"])) < 1e-8
    chart("drift", "Semimajor axis")
    assert "227,337" in element("details").text
    choose("measure", "4")
    assert "Outside model" in element("numbers").text
    with collect("download", "drift.csv").open() as source:
        measured = list(csv.DictReader(source))
    assert len(measured) == 120
    choose("measure", "inner")
    assert "packet #2726" in element("figureTitle").text
    with collect("download", "inner-orbit.csv").open() as file:
        trace = list(csv.DictReader(file))
    assert len(trace) == 101 and float(trace[-1]["r_AU"]) < 0.17
    element("local").send_keys(str(bad))
    wait.until(lambda _: element("notice").is_displayed())
    element("local").send_keys(str(record))
    wait.until(lambda _: "run=current" in driver.current_url)
    assert "2006" in element("settings").text
    click("continue")
    wait.until(lambda _: element("status").text == "Checkpoint loaded")
    assert "Seed 2006" in element("context").text
    assert "2 d cap" in element("context").text
    change("target", 100000.005)
    click("run")
    wait.until(lambda _: element("status").text == "Complete")
    resumed = json.loads(collect("saveState", "disk-checkpoint.json").read_text())
    assert resumed["profiles"][:101] == checkpoint["profiles"]
    assert resumed["initialRows"] == checkpoint["initialRows"]
    assert resumed["profiles"][-1]["years"] == 100000.005
    print(
        "Ensemble, SVG, ancestry, profiles, budgets, drift, local files and round-trip continuation passed."
    )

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
    parser.add_argument(
        "--long", action="store_true", help="Integrate all the way to 0.1 AU"
    )
    args = parser.parse_args()
    options = webdriver.FirefoxOptions()
    options.enable_bidi = True
    if args.headless:
        options.add_argument("-headless")
        options.set_preference("ui.useOverlayScrollbars", 0)
    with TemporaryDirectory() as downloads:
        options.set_preference("browser.download.folderList", 2)
        options.set_preference("browser.download.dir", downloads)
        options.set_preference(
            "browser.helperApps.neverAsk.saveToDisk",
            "application/json,text/csv,image/svg+xml",
        )
        with webdriver.Firefox(options=options) as firefox:
            check(firefox, args.url, Path(downloads), args.gpu, args.long)
