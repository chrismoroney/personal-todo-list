import SwiftUI

struct SignInView: View {
    var onDone: (Data) -> Void
    @State private var email = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error = ""

    var body: some View {
        Form {
            Section {
                TextField("Email", text: $email).textContentType(.username).keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                SecureField("Password", text: $password).textContentType(.password).onSubmit(signIn)
            } header: {
                Text("To-do planner").font(.largeTitle.bold()).foregroundStyle(Color.primary).textCase(nil).padding(.vertical)
            } footer: {
                if error.isEmpty { Text("Use the same email and password as the website.") } else { Text(error).foregroundStyle(.red) }
            }
            Button(busy ? "Signing in…" : "Sign in", action: signIn).disabled(busy || email.isEmpty || password.isEmpty)
        }
    }

    private func signIn() {
        guard !busy, !email.isEmpty, !password.isEmpty else { return }
        busy = true
        error = ""
        Task {
            do {
                let session = try await Supabase.signIn(email: email.trimmingCharacters(in: .whitespaces), password: password)
                password = ""
                onDone(session)
            } catch let e as APIError {
                error = e.localizedDescription
            } catch {
                self.error = "Couldn't reach the server. Check your connection and try again."
            }
            busy = false
        }
    }
}
