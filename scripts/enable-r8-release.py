#!/usr/bin/env python3
"""Apply the pinned, release-only R8 configuration after Capacitor sync.

This script is deliberately idempotent because the Android project is generated
inside CI from the pinned Capacitor package rather than committed to the repo.
"""
from pathlib import Path
import re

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


def patch_release_config(app_gradle: Path) -> None:
    source = app_gradle.read_text(encoding="utf-8")

    # The release workflow adds a signingConfigs.release block before
    # buildTypes.release. Avoid matching that block: patch the actual minify
    # declaration belonging to the generated Android application buildType.
    false_lines = list(re.finditer(r"(?m)^([ \t]*)minifyEnabled false[ \t]*$", source))
    true_lines = list(re.finditer(r"(?m)^([ \t]*)minifyEnabled true[ \t]*$", source))
    if len(false_lines) == 1 and not true_lines:
        match = false_lines[0]
        source = source[:match.start()] + f"{match.group(1)}minifyEnabled true" + source[match.end():]
    elif len(true_lines) != 1 or false_lines:
        fail(f"expected one Release minifyEnabled declaration; found false={len(false_lines)}, true={len(true_lines)}")

    # Resource shrinking is enabled only beside the Release minify setting.
    minify_line = re.search(r"(?m)^([ \t]*)minifyEnabled true[ \t]*$", source)
    if not minify_line:
        fail("Release minifyEnabled true declaration is missing")
    indent = minify_line.group(1)
    shrink_lines = list(re.finditer(r"(?m)^([ \t]*)shrinkResources (?:true|false)[ \t]*$", source))
    if len(shrink_lines) > 1:
        fail("multiple shrinkResources declarations found in generated app Gradle file")
    if shrink_lines:
        match = shrink_lines[0]
        source = source[:match.start()] + f"{match.group(1)}shrinkResources true" + source[match.end():]
    else:
        minify_line = re.search(r"(?m)^([ \t]*)minifyEnabled true[ \t]*$", source)
        source = source[:minify_line.end()] + f"\n{indent}shrinkResources true" + source[minify_line.end():]

    source = source.replace("getDefaultProguardFile('proguard-android.txt')",
                            "getDefaultProguardFile('proguard-android-optimize.txt')")
    source = source.replace('getDefaultProguardFile("proguard-android.txt")',
                            'getDefaultProguardFile("proguard-android-optimize.txt")')
    if "proguard-android-optimize.txt" not in source:
        fail("application Release must use Android's optimized default R8 rules")
    if not re.search(r"(?m)^\s*proguardFiles .*['\"]proguard-rules\.pro['\"]", source):
        fail("application Release must include app/proguard-rules.pro")

    app_gradle.write_text(source, encoding="utf-8")

    # Retain line information for retraceable crash/ANR traces without keeping
    # application classes, methods, or packages. Capacitor/Firebase libraries
    # supply their own consumer rules for reflection and runtime entry points.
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
    if re.search(r"(?m)^\s*-keep\s+(?:class|classmembers)\s+\*\*?", rules_text):
        fail("broad app-level keep rule found; review it before enabling R8")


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
    patch_release_config(app_gradle)

    root_text = root_gradle.read_text(encoding="utf-8")
    capacitor_text = capacitor_gradle.read_text(encoding="utf-8")
    wrapper_text = wrapper.read_text(encoding="utf-8")
    app_text = app_gradle.read_text(encoding="utf-8")
    for check, condition in (
        ("root AGP", f"com.android.tools.build:gradle:{AGP_VERSION}" in root_text),
        ("Capacitor AGP", f"com.android.tools.build:gradle:{AGP_VERSION}" in capacitor_text),
        ("Gradle wrapper", f"gradle-{GRADLE_VERSION}-all.zip" in wrapper_text),
        ("release minification", len(re.findall(r"(?m)^\s*minifyEnabled true\s*$", app_text)) == 1),
        ("release resource shrinking", len(re.findall(r"(?m)^\s*shrinkResources true\s*$", app_text)) == 1),
        ("optimized Android rules", "proguard-android-optimize.txt" in app_text),
    ):
        if not condition:
            fail(f"post-configuration assertion failed: {check}")

    print(f"Fifty Fit R8 release preflight passed (AGP {AGP_VERSION}, Gradle {GRADLE_VERSION}; debug remains unminified).")


if __name__ == "__main__":
    main()
