#!/usr/bin/env python3
"""Apply the pinned, release-only R8 configuration after Capacitor sync.

This script is deliberately idempotent because the Android project is generated
inside CI from the pinned Capacitor package rather than committed to the repo.
"""
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
AGP_VERSION = "8.13.2"
GRADLE_VERSION = "8.13"


def fail(message: str) -> None:
    raise SystemExit(f"R8 preflight failed: {message}")


def pin_agp(path: Path) -> None:
    if not path.is_file():
        fail(f"expected Gradle build file is missing: {path.relative_to(ROOT)}")
    source = path.read_text(encoding="utf-8")
    pattern = r"(com\.android\.tools\.build:gradle:)[0-9]+(?:\.[0-9]+){1,3}"
    updated, count = re.subn(pattern, rf"\g<1>{AGP_VERSION}", source)
    if count != 1:
        if count == 0 and f"com.android.tools.build:gradle:{AGP_VERSION}" in source:
            updated = source
        else:
            fail(f"expected exactly one Android Gradle Plugin dependency in {path.relative_to(ROOT)}; found {count}")
    path.write_text(updated, encoding="utf-8")


def patch_release_block(app_gradle: Path) -> None:
    source = app_gradle.read_text(encoding="utf-8")
    match = re.search(r"(?s)(\brelease\s*\{)(.*?)(\n\s*\})", source)
    if not match:
        fail("release buildType block was not found in android/app/build.gradle")

    body = match.group(2)
    minify_matches = list(re.finditer(r"(?m)^(\s*)minifyEnabled\s+(true|false)\s*$", body))
    if len(minify_matches) > 1:
        fail("release buildType contains more than one minifyEnabled declaration")
    if minify_matches:
        indent = minify_matches[0].group(1)
        body = re.sub(r"(?m)^(\s*)minifyEnabled\s+(?:true|false)\s*$", rf"\g<1>minifyEnabled true", body, count=1)
    else:
        indent_match = re.search(r"(?m)^(\s*)\S", body)
        indent = (indent_match.group(1) if indent_match else "            ")
        body = f"\n{indent}minifyEnabled true" + body

    shrink_matches = list(re.finditer(r"(?m)^\s*shrinkResources\s+(?:true|false)\s*$", body))
    if len(shrink_matches) > 1:
        fail("release buildType contains more than one shrinkResources declaration")
    if shrink_matches:
        body = re.sub(r"(?m)^(\s*)shrinkResources\s+(?:true|false)\s*$", rf"\g<1>shrinkResources true", body, count=1)
    else:
        minify_line = re.search(r"(?m)^(\s*)minifyEnabled true\s*$", body)
        if not minify_line:
            fail("could not locate minifyEnabled true after patch")
        indent = minify_line.group(1)
        insert_at = minify_line.end()
        body = body[:insert_at] + f"\n{indent}shrinkResources true" + body[insert_at:]

    body = body.replace("getDefaultProguardFile('proguard-android.txt')",
                        "getDefaultProguardFile('proguard-android-optimize.txt')")
    body = body.replace('getDefaultProguardFile("proguard-android.txt")',
                        'getDefaultProguardFile("proguard-android-optimize.txt")')
    if "proguard-android-optimize.txt" not in body or "'proguard-rules.pro'" not in body and '"proguard-rules.pro"' not in body:
        fail("release buildType must use the optimized default rules and app proguard-rules.pro")

    updated = source[:match.start(2)] + body + source[match.end(2):]
    app_gradle.write_text(updated, encoding="utf-8")

    # Retain retraceable source locations without keeping application classes,
    # methods, or packages. Capacitor/Firebase plugins supply their own consumer
    # rules for reflection and runtime entry points.
    rules = app_gradle.parent / "proguard-rules.pro"
    if not rules.exists():
        rules.write_text("# Fifty Fit application R8 rules.\n", encoding="utf-8")
    rules_text = rules.read_text(encoding="utf-8")
    marker = "# FIFTYFIT_R8_LINE_INFO_V1"
    if marker not in rules_text:
        suffix = "" if not rules_text or rules_text.endswith("\n") else "\n"
        rules_text += (
            f"{suffix}\n{marker}\n"
            "# Preserve line numbers for deobfuscated crash and ANR stack traces.\n"
            "-keepattributes SourceFile,LineNumberTable\n"
        )
        rules.write_text(rules_text, encoding="utf-8")
    if "-keep class **" in rules_text or "-keep class *" in rules_text:
        fail("broad package/class keep rule found in app rules; review it before enabling R8")


def pin_gradle_wrapper(wrapper: Path) -> None:
    if not wrapper.is_file():
        fail(f"Gradle wrapper properties missing: {wrapper.relative_to(ROOT)}")
    source = wrapper.read_text(encoding="utf-8")
    updated, count = re.subn(
        r"(distributionUrl=.*?/gradle-)[0-9]+(?:\.[0-9]+){1,2}-(?:all|bin)\.zip",
        rf"\g<1>{GRADLE_VERSION}-all.zip",
        source,
    )
    if count != 1:
        if f"gradle-{GRADLE_VERSION}-all.zip" in source:
            updated = source
        else:
            fail(f"could not pin Gradle wrapper to {GRADLE_VERSION}")
    wrapper.write_text(updated, encoding="utf-8")


def main() -> None:
    root_gradle = ROOT / "android/build.gradle"
    capacitor_gradle = ROOT / "node_modules/@capacitor/android/capacitor/build.gradle"
    app_gradle = ROOT / "android/app/build.gradle"
    wrapper = ROOT / "android/gradle/wrapper/gradle-wrapper.properties"

    pin_agp(root_gradle)
    pin_agp(capacitor_gradle)
    pin_gradle_wrapper(wrapper)
    if not app_gradle.is_file():
        fail("android/app/build.gradle missing after Capacitor sync")
    patch_release_block(app_gradle)

    root_text = root_gradle.read_text(encoding="utf-8")
    capacitor_text = capacitor_gradle.read_text(encoding="utf-8")
    wrapper_text = wrapper.read_text(encoding="utf-8")
    app_text = app_gradle.read_text(encoding="utf-8")
    release = re.search(r"(?s)\brelease\s*\{(.*?)\n\s*\}", app_text)
    if not release:
        fail("release buildType disappeared after configuration")
    release_body = release.group(1)
    for check, condition in (
        ("root AGP", f"com.android.tools.build:gradle:{AGP_VERSION}" in root_text),
        ("Capacitor AGP", f"com.android.tools.build:gradle:{AGP_VERSION}" in capacitor_text),
        ("Gradle wrapper", f"gradle-{GRADLE_VERSION}-all.zip" in wrapper_text),
        ("release minification", bool(re.search(r"(?m)^\s*minifyEnabled true\s*$", release_body))),
        ("release resource shrinking", bool(re.search(r"(?m)^\s*shrinkResources true\s*$", release_body))),
        ("optimized Android rules", "proguard-android-optimize.txt" in release_body),
    ):
        if not condition:
            fail(f"post-configuration assertion failed: {check}")

    print(f"Fifty Fit R8 release preflight passed (AGP {AGP_VERSION}, Gradle {GRADLE_VERSION}; debug remains unminified).")


if __name__ == "__main__":
    main()
