import SwiftUI
import UserNotifications

struct RemindersView: View {
    @State private var settings = ReminderSettings.load()
    @State private var status: UNAuthorizationStatus?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var phase

    var body: some View {
        NavigationStack {
            Form {
                if status == .notDetermined {
                    Section {
                        Button("Turn on reminders", action: ask)
                    } footer: {
                        Text("Your iPhone will ask whether To-do can send notifications.")
                    }
                } else if status == .denied {
                    Section {
                        Button("Open Settings") { openURL(URL(string: UIApplication.openNotificationSettingsURLString)!) }
                    } footer: {
                        Text("Notifications are off for To-do. Turn them on in Settings to get reminders.")
                    }
                }
                Section {
                    Picker("Before an event", selection: $settings.lead) {
                        Text("None").tag(Int?.none)
                        ForEach(ReminderSettings.leads, id: \.self) { Text(name($0)).tag(Int?.some($0)) }
                    }
                    Toggle("Evening before", isOn: $settings.evening)
                } header: {
                    Text("Events")
                } footer: {
                    Text("The evening before, you get one list of the next day's events at \(Day.clock("20:00") ?? "8 PM"). All-day events are only in that list. An event's own reminder, set in its edit window, wins over this.")
                }
                Section {
                    Toggle("To-dos with a time", isOn: $settings.todos)
                } header: {
                    Text("To-dos")
                } footer: {
                    Text("Reminds you at the time a to-do is due. A to-do's own reminder, set in its edit window, wins over this.")
                }
            }
            .navigationTitle("Reminders")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .task(id: phase) { await check() }
        .onChange(of: settings) {
            settings.save()
            Task { await Reminders.update() }
        }
    }

    private func name(_ minutes: Int) -> String {
        switch minutes {
        case 0: "When it starts"
        case ..<60: "\(minutes) minutes"
        case 60: "1 hour"
        default: "\(minutes / 60) hours"
        }
    }

    private func check() async {
        status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        await Reminders.update()
    }

    private func ask() {
        Task {
            _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
            await check()
        }
    }
}
