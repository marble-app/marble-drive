import SwiftUI

/// What the owner has to do, project by project: a board an agent on the
/// drive compiles, drawn fresh each time, and opened one project at a time.
struct ProjectsView: View {
    var body: some View {
        ScrollView {
            Color.clear.frame(height: 1)
        }
        .background(Palette.paper.ignoresSafeArea())
        .paperTop()
        .navigationTitle("Projects")
    }
}
