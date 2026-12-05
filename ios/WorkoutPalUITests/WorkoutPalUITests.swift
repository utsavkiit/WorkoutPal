import XCTest

final class WorkoutPalUITests: XCTestCase {
  private var app: XCUIApplication!

  override func setUpWithError() throws {
    continueAfterFailure = false
    app = XCUIApplication()
    addUIInterruptionMonitor(withDescription: "System alerts") { alert in
      for label in ["Don’t Allow", "Don't Allow", "Allow"] where alert.buttons[label].exists {
        alert.buttons[label].tap()
        return true
      }
      return false
    }
  }

  @MainActor
  private func launch(reset: Bool = true) {
    app.launchArguments = reset ? ["--ui-testing", "--ui-testing-reset"] : ["--ui-testing"]
    app.launch()
    XCTAssertTrue(app.staticTexts["screen-workout-title"].waitForExistence(timeout: 20))
  }

  @MainActor
  private func relaunchPreservingData() {
    app.terminate()
    launch(reset: false)
  }

  @MainActor
  private func replaceText(_ element: XCUIElement, with text: String) {
    XCTAssertTrue(element.waitForExistence(timeout: 5))
    element.tap()
    if let current = element.value as? String, !current.isEmpty {
      element.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count))
    }
    element.typeText(text)
  }

  @MainActor
  private func chooseExercise(_ name: String) {
    let add = app.buttons["add-workout-exercise"]
    XCTAssertTrue(add.waitForExistence(timeout: 5))
    add.tap()
    replaceText(app.textFields["Search exercises"], with: name)
    if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
    let result = app.buttons["Select \(name)"]
    XCTAssertTrue(result.waitForExistence(timeout: 5))
    result.tap()
    XCTAssertTrue(app.staticTexts[name].waitForExistence(timeout: 5))
  }

  @MainActor
  private func tapScrollableButton(_ identifier: String) {
    let button = app.buttons[identifier]
    for _ in 0..<5 where !button.isHittable { app.swipeUp() }
    XCTAssertTrue(button.isHittable)
    button.tap()
  }

  @MainActor
  private func completeWeightedSet(number: Int, weight: String, reps: String) {
    replaceText(app.textFields["Set \(number) weight"], with: weight)
    replaceText(app.textFields["Set \(number) reps"], with: reps)
    app.buttons.matching(identifier: "Complete set").element(boundBy: number - 1).tap()
    app.tap()
    XCTAssertTrue(app.otherElements["rest-timer"].waitForExistence(timeout: 5))
  }

  @MainActor
  func testPrimaryTabNavigationAndEmptyStates() throws {
    launch()
    XCTAssertTrue(app.staticTexts["No routines yet"].exists)

    app.buttons["tab-plan"].tap()
    XCTAssertTrue(app.staticTexts["screen-plan-title"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.staticTexts["Your week, in order"].exists)

    app.buttons["tab-history"].tap()
    XCTAssertTrue(app.staticTexts["screen-history-title"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.staticTexts["No workouts yet"].exists)

    app.buttons["tab-settings"].tap()
    XCTAssertTrue(app.staticTexts["screen-settings-title"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.staticTexts["Local mode"].exists)

    app.buttons["tab-workout"].tap()
    XCTAssertTrue(app.staticTexts["screen-workout-title"].waitForExistence(timeout: 5))
  }

  @MainActor
  func testSettingsPersistAcrossRelaunch() throws {
    launch()
    app.buttons["tab-settings"].tap()

    let kilograms = app.buttons["Weight unit kg"]
    kilograms.tap()
    XCTAssertTrue(kilograms.isSelected)

    replaceText(app.textFields["Rest timer seconds"], with: "45")
    app.swipeDown()
    app.buttons["tab-workout"].tap()

    relaunchPreservingData()
    app.buttons["tab-settings"].tap()
    XCTAssertTrue(app.buttons["Weight unit kg"].isSelected)
    XCTAssertEqual(app.textFields["Rest timer seconds"].value as? String, "45")
  }

  @MainActor
  func testRoutineCreateEditDuplicateDeleteLifecycle() throws {
    launch()
    app.buttons["tab-plan"].tap()
    tapScrollableButton("Saved workouts")
    app.buttons["New routine"].tap()

    app.buttons["Save routine"].tap()
    XCTAssertTrue(app.alerts["Name your routine"].waitForExistence(timeout: 3))
    app.alerts.buttons["OK"].tap()

    replaceText(app.textFields["Routine name"], with: "Push Day")
    app.textFields["Routine name"].typeText("\n")
    app.buttons["Add exercise"].tap()
    replaceText(app.textFields["Search exercises"], with: "Barbell Bench Press")
    if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
    let benchPress = app.buttons["Select Barbell Bench Press"]
    XCTAssertTrue(benchPress.waitForExistence(timeout: 5))
    benchPress.tap()
    XCTAssertTrue(app.textFields["Search exercises"].waitForNonExistence(timeout: 5))
    app.buttons["Increase Barbell Bench Press sets"].tap()
    XCTAssertTrue(app.staticTexts["4 sets"].exists)
    app.buttons["Save routine"].tap()

    XCTAssertTrue(app.buttons["Open routine Push Day"].waitForExistence(timeout: 5))
    relaunchPreservingData()
    app.buttons["tab-plan"].tap()
    tapScrollableButton("Saved workouts")
    app.buttons["Open routine Push Day"].tap()
    replaceText(app.textFields["Routine name"], with: "Upper Day")
    app.textFields["Routine name"].typeText("\n")
    app.buttons["Decrease Barbell Bench Press sets"].tap()
    let saveEditedRoutine = app.buttons["Save routine"]
    saveEditedRoutine.tap()
    let editedRoutine = app.buttons["Open routine Upper Day"]
    if !editedRoutine.waitForExistence(timeout: 3), saveEditedRoutine.exists {
      saveEditedRoutine.tap()
    }
    XCTAssertTrue(editedRoutine.waitForExistence(timeout: 5))
    app.buttons["Routine options for Upper Day"].tap()
    app.alerts.buttons["Duplicate"].tap()
    XCTAssertTrue(app.buttons["Open routine Upper Day Copy"].waitForExistence(timeout: 5))

    app.buttons["Routine options for Upper Day Copy"].tap()
    app.alerts.buttons["Delete"].tap()
    XCTAssertFalse(app.buttons["Open routine Upper Day Copy"].waitForExistence(timeout: 2))

    app.buttons["Routine options for Upper Day"].tap()
    app.alerts.buttons["Delete"].tap()
    XCTAssertTrue(app.staticTexts["Build your first routine"].waitForExistence(timeout: 5))
  }

  @MainActor
  func testWorkoutValidationExerciseControlsAndDiscard() throws {
    launch()
    app.buttons["start-empty-workout"].tap()
    XCTAssertTrue(app.staticTexts["active-workout-name"].waitForExistence(timeout: 5))

    tapScrollableButton("finish-workout-footer")
    XCTAssertTrue(app.alerts["Not finished"].waitForExistence(timeout: 3))
    app.alerts.buttons["OK"].tap()

    chooseExercise("Barbell Bench Press")
    app.buttons["Complete set"].firstMatch.tap()
    XCTAssertTrue(app.alerts["Enter weight and reps first"].waitForExistence(timeout: 3))
    app.alerts.buttons["OK"].tap()
    XCTAssertTrue(app.buttons["Complete set"].firstMatch.exists)
    app.buttons["Add set to Barbell Bench Press"].tap()
    XCTAssertTrue(app.textFields["Set 4 weight"].waitForExistence(timeout: 5))
    app.buttons.matching(identifier: "Remove set").element(boundBy: 3).tap()
    XCTAssertFalse(app.textFields["Set 4 weight"].waitForExistence(timeout: 2))

    chooseExercise("Push-Up")
    app.buttons["Move Push-Up up"].tap()
    app.buttons["Remove Push-Up"].tap()
    app.alerts.buttons["Cancel"].tap()
    XCTAssertTrue(app.staticTexts["Push-Up"].exists)
    app.buttons["Remove Push-Up"].tap()
    app.alerts.buttons["Remove"].tap()
    XCTAssertFalse(app.staticTexts["Push-Up"].waitForExistence(timeout: 2))

    tapScrollableButton("discard-workout")
    app.alerts.buttons["Keep workout"].tap()
    XCTAssertTrue(app.staticTexts["active-workout-name"].exists)
    tapScrollableButton("discard-workout")
    app.alerts.buttons["Discard"].tap()
    XCTAssertTrue(app.buttons["start-empty-workout"].waitForExistence(timeout: 5))
  }

  @MainActor
  func testWorkoutRelaunchCompletionHistoryEditAndDelete() throws {
    launch()
    app.buttons["start-empty-workout"].tap()
    chooseExercise("Barbell Bench Press")
    completeWeightedSet(number: 1, weight: "100", reps: "8")

    relaunchPreservingData()
    XCTAssertTrue(app.staticTexts["WORKOUT IN PROGRESS"].exists)
    app.buttons["Resume workout"].tap()
    XCTAssertEqual(app.textFields["Set 1 weight"].value as? String, "100")
    XCTAssertEqual(app.textFields["Set 1 reps"].value as? String, "8")
    XCTAssertTrue(app.buttons["Mark set incomplete"].firstMatch.exists)
    app.buttons["Mark set incomplete"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Complete set"].firstMatch.waitForExistence(timeout: 1))

    relaunchPreservingData()
    app.buttons["Resume workout"].tap()
    XCTAssertTrue(app.buttons["Complete set"].firstMatch.exists)
    app.buttons["Complete set"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Mark set incomplete"].firstMatch.waitForExistence(timeout: 1))
    app.tap()
    XCTAssertTrue(app.otherElements["rest-timer"].waitForExistence(timeout: 5))

    tapScrollableButton("finish-workout-footer")
    XCTAssertTrue(app.staticTexts["screen-history-title"].waitForExistence(timeout: 8))
    app.buttons["Open history Quick Workout"].tap()
    XCTAssertTrue(app.staticTexts["history-detail-title"].waitForExistence(timeout: 5))

    app.buttons["Edit"].tap()
    app.buttons["Delete set 1"].tap()
    app.alerts.buttons["Delete"].tap()
    XCTAssertTrue(app.alerts["Not deleted"].waitForExistence(timeout: 3))
    app.alerts.buttons["OK"].tap()

    replaceText(app.textFields["Workout name"], with: "Edited Workout")
    replaceText(app.textFields["Barbell Bench Press set 1 weight"], with: "105")
    replaceText(app.textFields["Barbell Bench Press set 1 reps"], with: "9")
    app.buttons["Save"].tap()
    XCTAssertTrue(app.staticTexts["Edited Workout"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.staticTexts["105 lb"].exists)
    XCTAssertTrue(app.staticTexts["9"].exists)

    relaunchPreservingData()
    app.buttons["tab-history"].tap()
    app.buttons["Open history Edited Workout"].tap()
    XCTAssertTrue(app.staticTexts["Edited Workout"].waitForExistence(timeout: 5))
    app.buttons["Delete workout"].tap()
    app.alerts.buttons["Delete"].tap()
    XCTAssertTrue(app.staticTexts["No workouts yet"].waitForExistence(timeout: 5))
  }

  @MainActor
  func testCustomBodyweightExerciseCanBeLogged() throws {
    launch()
    app.buttons["start-empty-workout"].tap()
    app.buttons["add-workout-exercise"].tap()
    app.buttons["Create custom exercise"].tap()
    replaceText(app.textFields["Exercise name"], with: "UI Squat")
    app.keyboards.buttons["Return"].tap()
    app.buttons["Bodyweight"].tap()
    app.buttons["Create exercise"].tap()

    XCTAssertTrue(app.staticTexts["UI Squat"].waitForExistence(timeout: 5))
    replaceText(app.textFields["Set 1 reps"], with: "12")
    app.buttons["Complete set"].firstMatch.tap()
    app.tap()
    XCTAssertTrue(app.otherElements["rest-timer"].waitForExistence(timeout: 5))
    tapScrollableButton("finish-workout-footer")
    XCTAssertTrue(app.buttons["Open history Quick Workout"].waitForExistence(timeout: 8))
  }
}
