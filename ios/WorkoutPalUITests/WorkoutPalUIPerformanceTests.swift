import XCTest

final class WorkoutPalUIPerformanceTests: XCTestCase {
  private var app: XCUIApplication!
  private let sampleCount = 3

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
  private func setLaunchArguments(reset: Bool) {
    app.launchArguments = reset ? ["--ui-testing", "--ui-testing-reset"] : ["--ui-testing"]
  }

  @MainActor
  private func launch(reset: Bool = true) {
    if app.state != .notRunning { app.terminate() }
    setLaunchArguments(reset: reset)
    app.launch()
    XCTAssertTrue(app.staticTexts["screen-workout-title"].waitForExistence(timeout: 20))
  }

  @MainActor
  private func replaceText(_ element: XCUIElement, with text: String) {
    XCTAssertTrue(element.waitForExistence(timeout: 5))
    element.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    if let current = element.value as? String,
       !current.isEmpty,
       current != element.label,
       current != "0" {
      element.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count))
    }
    element.typeText(text)
    if element.value as? String != text, let current = element.value as? String {
      element.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count))
      RunLoop.current.run(until: Date().addingTimeInterval(0.25))
      element.typeText(text)
    }
  }

  @MainActor
  private func waitUntil(timeout: TimeInterval, _ condition: () -> Bool) -> Bool {
    let deadline = Date().addingTimeInterval(timeout)
    repeat {
      if condition() { return true }
      RunLoop.current.run(until: Date().addingTimeInterval(0.02))
    } while Date() < deadline
    return condition()
  }

  @MainActor
  private func startWorkout() {
    app.buttons["start-empty-workout"].tap()
    XCTAssertTrue(app.staticTexts["active-workout-name"].waitForExistence(timeout: 5))
  }

  @MainActor
  private func chooseExercise(_ name: String) {
    app.buttons["add-workout-exercise"].tap()
    let search = app.textFields["exercise-search"]
    replaceText(search, with: name)
    if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
    let result = app.buttons["Select \(name)"]
    XCTAssertTrue(result.waitForExistence(timeout: 5))
    result.tap()
    XCTAssertTrue(app.staticTexts[name].waitForExistence(timeout: 5))
  }

  @MainActor
  private func enterWeightedSet(weight: String = "100", reps: String = "8") {
    replaceText(app.textFields["Set 1 weight"], with: weight)
    replaceText(app.textFields["Set 1 reps"], with: reps)
    app.staticTexts["Barbell Bench Press"].firstMatch.tap()
    let complete = app.buttons["Complete set"].firstMatch
    XCTAssertTrue(complete.waitForExistence(timeout: 5))
    makeHittable(complete)
  }

  @MainActor
  private func completeWeightedSet() {
    app.buttons["Complete set"].firstMatch.tap()
    app.tap()
    XCTAssertTrue(app.otherElements["rest-timer"].waitForExistence(timeout: 5))
  }

  @MainActor
  private func makeHittable(_ element: XCUIElement) {
    for _ in 0..<6 where !element.isHittable { app.swipeUp() }
    XCTAssertTrue(element.isHittable)
  }

  @MainActor
  private func prepareCompletedWorkout() {
    launch()
    startWorkout()
    chooseExercise("Barbell Bench Press")
    enterWeightedSet()
    completeWeightedSet()
  }

  @MainActor
  private func assertLatency(
    _ name: String,
    medianBudget: TimeInterval,
    worstBudget: TimeInterval,
    prepare: () -> Void,
    action: () -> Void,
    waitForResult: () -> Bool
  ) {
    var samples: [TimeInterval] = []
    for _ in 0..<sampleCount {
      prepare()
      let startedAt = ProcessInfo.processInfo.systemUptime
      action()
      XCTAssertTrue(waitForResult(), "\(name) did not reach its visible result")
      samples.append(ProcessInfo.processInfo.systemUptime - startedAt)
    }

    let sorted = samples.sorted()
    let median = sorted[sorted.count / 2]
    let worst = sorted.last ?? 0
    let formattedSamples = samples.map { String(format: "%.3f", $0) }.joined(separator: ",")
    let evidence = "{\"metric\":\"\(name)\",\"samplesSeconds\":[\(formattedSamples)],\"medianSeconds\":\(String(format: "%.3f", median)),\"worstSeconds\":\(String(format: "%.3f", worst)),\"medianBudgetSeconds\":\(medianBudget),\"worstBudgetSeconds\":\(worstBudget)}"
    let attachment = XCTAttachment(string: evidence)
    attachment.name = "UI performance - \(name)"
    attachment.lifetime = .keepAlways
    add(attachment)
    print("[UI-PERF] \(evidence)")

    XCTAssertLessThanOrEqual(median, medianBudget, "\(name) median exceeded its budget")
    XCTAssertLessThanOrEqual(worst, worstBudget, "\(name) worst sample exceeded its budget")
  }

  @MainActor
  func testProcessLaunchToUsableHome() throws {
    launch()
    assertLatency(
      "process-launch-to-usable-home",
      medianBudget: 5.0,
      worstBudget: 8.0,
      prepare: {
        self.app.terminate()
        self.setLaunchArguments(reset: false)
      },
      action: { self.app.launch() },
      waitForResult: { self.waitUntil(timeout: 12) { self.app.staticTexts["screen-workout-title"].exists } }
    )
  }

  @MainActor
  func testPrimaryTabTransitionResponsiveness() throws {
    assertLatency(
      "workout-to-routines-tab",
      medianBudget: 0.8,
      worstBudget: 1.6,
      prepare: { self.launch() },
      action: { self.app.buttons["tab-routines"].tap() },
      waitForResult: { self.waitUntil(timeout: 5) { self.app.staticTexts["screen-routines-title"].exists } }
    )
  }

  @MainActor
  func testStartWorkoutResponsiveness() throws {
    assertLatency(
      "start-workout",
      medianBudget: 1.2,
      worstBudget: 2.5,
      prepare: { self.launch() },
      action: { self.app.buttons["start-empty-workout"].tap() },
      waitForResult: { self.waitUntil(timeout: 5) { self.app.staticTexts["active-workout-name"].exists } }
    )
  }

  @MainActor
  func testExercisePickerOpenResponsiveness() throws {
    assertLatency(
      "open-exercise-picker",
      medianBudget: 1.0,
      worstBudget: 2.0,
      prepare: {
        self.launch()
        self.startWorkout()
      },
      action: { self.app.buttons["add-workout-exercise"].tap() },
      waitForResult: { self.waitUntil(timeout: 5) { self.app.textFields["exercise-search"].exists } }
    )
  }

  @MainActor
  func testExerciseSearchResponsiveness() throws {
    assertLatency(
      "exercise-search-to-result",
      medianBudget: 1.5,
      worstBudget: 3.0,
      prepare: {
        self.launch()
        self.startWorkout()
        self.app.buttons["add-workout-exercise"].tap()
        let search = self.app.textFields["exercise-search"]
        XCTAssertTrue(search.waitForExistence(timeout: 5))
        search.tap()
        XCTAssertTrue(self.app.keyboards.firstMatch.waitForExistence(timeout: 5))
        RunLoop.current.run(until: Date().addingTimeInterval(0.25))
      },
      action: {
        self.app.textFields["exercise-search"].typeText("Barbell Bench Press")
      },
      waitForResult: { self.waitUntil(timeout: 5) { self.app.buttons["Select Barbell Bench Press"].exists } }
    )
  }

  @MainActor
  func testSetCheckboxFeedbackResponsiveness() throws {
    assertLatency(
      "complete-set-to-checkbox-feedback",
      medianBudget: 0.5,
      worstBudget: 0.75,
      prepare: {
        self.launch()
        self.startWorkout()
        self.chooseExercise("Barbell Bench Press")
        self.enterWeightedSet()
      },
      action: { self.app.buttons["Complete set"].firstMatch.tap() },
      waitForResult: { self.waitUntil(timeout: 2) { self.app.buttons["Mark set incomplete"].exists } }
    )
  }

  @MainActor
  func testFinishWorkoutResponsiveness() throws {
    assertLatency(
      "finish-workout-to-history",
      medianBudget: 2.5,
      worstBudget: 5.0,
      prepare: {
        self.prepareCompletedWorkout()
        self.makeHittable(self.app.buttons["finish-workout-footer"])
      },
      action: { self.app.buttons["finish-workout-footer"].tap() },
      waitForResult: { self.waitUntil(timeout: 8) { self.app.staticTexts["screen-history-title"].exists } }
    )
  }

  @MainActor
  func testActiveWorkoutRecoveryResponsiveness() throws {
    assertLatency(
      "relaunch-to-active-workout-recovery",
      medianBudget: 5.0,
      worstBudget: 8.0,
      prepare: {
        self.launch()
        self.startWorkout()
        self.app.terminate()
        self.setLaunchArguments(reset: false)
      },
      action: { self.app.launch() },
      waitForResult: { self.waitUntil(timeout: 12) { self.app.staticTexts["WORKOUT IN PROGRESS"].exists } }
    )
  }

  @MainActor
  func testHistorySaveResponsiveness() throws {
    assertLatency(
      "save-history-edit",
      medianBudget: 2.0,
      worstBudget: 4.0,
      prepare: {
        self.prepareCompletedWorkout()
        self.makeHittable(self.app.buttons["finish-workout-footer"])
        self.app.buttons["finish-workout-footer"].tap()
        XCTAssertTrue(self.app.buttons["Open history Quick Workout"].waitForExistence(timeout: 8))
        self.app.buttons["Open history Quick Workout"].tap()
        XCTAssertTrue(self.app.staticTexts["history-detail-title"].waitForExistence(timeout: 5))
        self.app.buttons["Edit"].tap()
        self.replaceText(self.app.textFields["Workout name"], with: "Performance Edit")
        if self.app.keyboards.buttons["Return"].exists { self.app.keyboards.buttons["Return"].tap() }
      },
      action: { self.app.buttons["Save"].tap() },
      waitForResult: { self.waitUntil(timeout: 5) { self.app.staticTexts["Performance Edit"].exists } }
    )
  }
}
