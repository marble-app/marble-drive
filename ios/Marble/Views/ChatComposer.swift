import PhotosUI
import SwiftUI
import UIKit

/// A picture on its way to an agent: shown at once, kept by the drive as
/// soon as it is picked, so sending does not wait on it.
struct Attachment: Identifiable, Equatable {
    let id = UUID()
    var thumbnail: UIImage
    var uploaded: UploadedImage?
    var failed = false

    var ready: Bool { uploaded != nil }
}

/// Where a reply is written, the way the Claude app's is: the words first,
/// then a row under them with a plus for pictures, the model and its effort
/// in plain words, and the button that sends. While the agent works and
/// nothing is written, that button stops it.
struct ChatComposer: View {
    @Binding var draft: String
    @Binding var attachments: [Attachment]
    var placeholder: String
    /// The model, effort and login shown, and what picking one does.
    var picks: AgentPicks
    var pick: (AgentPicks) -> Void
    var running = false
    var sending = false
    var focus: FocusState<Bool>.Binding
    var send: () -> Void
    var stop: (() -> Void)? = nil

    @Environment(DriveSession.self) private var session
    @State private var photosShown = false
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var cameraShown = false

    private var hasWords: Bool { !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private var canSend: Bool { !sending && (hasWords || !attachments.isEmpty) && attachments.allSatisfy { $0.ready || $0.failed } }
    private var showsStop: Bool { running && !hasWords && attachments.isEmpty && stop != nil }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !attachments.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(attachments) { item in
                            AttachmentThumb(item: item) {
                                withAnimation(Motion.settle) { attachments.removeAll { $0.id == item.id } }
                            }
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.top, 12)
                }
            }
            TextField(placeholder, text: $draft, axis: .vertical)
                .font(.body)
                .lineLimit(1...8)
                .focused(focus)
                .padding(.horizontal, 16)
                .padding(.top, 13)
                .padding(.bottom, 4)
            HStack(spacing: 2) {
                attachMenu
                ModelMenu(setup: session.setup, picks: picks, pick: pick)
                Spacer(minLength: 4)
                if showsStop {
                    Button {
                        stop?()
                    } label: {
                        Image(systemName: "stop.fill")
                            .font(.system(size: 12, weight: .bold))
                            .frame(width: 34, height: 34)
                            .foregroundStyle(Palette.paper)
                            .background(Palette.ink, in: .circle)
                    }
                    .accessibilityLabel("Stop the agent")
                    .transition(.scale.combined(with: .opacity))
                } else {
                    Button(action: send) {
                        Group {
                            if sending {
                                ProgressView().tint(Palette.paper)
                            } else {
                                Image(systemName: "arrow.up").font(.body.weight(.semibold))
                            }
                        }
                        .frame(width: 34, height: 34)
                        .foregroundStyle(Palette.paper)
                        .background(canSend || sending ? Palette.ink : Palette.faint.opacity(0.5), in: .circle)
                    }
                    .disabled(!canSend)
                    .accessibilityLabel("Send")
                    .transition(.scale.combined(with: .opacity))
                }
            }
            .padding(.horizontal, 6)
            .padding(.bottom, 7)
            .animation(Motion.settle, value: showsStop)
        }
        .glassEffect(.regular, in: .rect(cornerRadius: Radius.float + 2, style: .continuous))
        .sensoryFeedback(.impact(weight: .light), trigger: sending) { _, now in now }
        .photosPicker(isPresented: $photosShown, selection: $photoItems, maxSelectionCount: 6, matching: .images)
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            photoItems = []
            Task {
                for item in items {
                    if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) { add(image) }
                }
            }
        }
        .fullScreenCover(isPresented: $cameraShown) {
            CameraPicker { image in add(image) }
                .ignoresSafeArea()
        }
    }

    private var attachMenu: some View {
        Menu {
            Button {
                photosShown = true
            } label: {
                Label("Photo library", systemImage: "photo.on.rectangle")
            }
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button {
                    cameraShown = true
                } label: {
                    Label("Take a photo", systemImage: "camera")
                }
            }
            Button {
                if let image = UIPasteboard.general.image { add(image) }
            } label: {
                Label("Paste a picture", systemImage: "doc.on.clipboard")
            }
            .disabled(!UIPasteboard.general.hasImages)
        } label: {
            Image(systemName: "plus")
                .font(.system(size: 18, weight: .regular))
                .foregroundStyle(Palette.ink)
                .frame(width: 38, height: 36)
                .contentShape(.rect)
        }
        .accessibilityLabel("Add a picture")
    }

    /// A picture added: shown now, sent to the drive now, at a size an agent
    /// reads well and a phone sends quickly.
    private func add(_ image: UIImage) {
        let small = image.fitted(maxSide: 2048)
        let data = small.jpegData(compressionQuality: 0.85)
        let client = session.client
        let item = Attachment(thumbnail: small.fitted(maxSide: 240), failed: data == nil || client == nil)
        let id = item.id
        withAnimation(Motion.settle) { attachments.append(item) }
        guard let data, let client else { return }
        Task {
            let saved = try? await client.upload(image: data, type: "image/jpeg", name: "Photo \(attachments.count).jpg")
            guard let i = attachments.firstIndex(where: { $0.id == id }) else { return }
            if let saved { attachments[i].uploaded = saved } else { attachments[i].failed = true }
        }
    }
}

/// A picture in the composer: what it shows, whether it has reached the
/// drive yet, and a way to take it out.
private struct AttachmentThumb: View {
    let item: Attachment
    let remove: () -> Void

    var body: some View {
        Image(uiImage: item.thumbnail)
            .resizable()
            .scaledToFill()
            .frame(width: 60, height: 60)
            .clipShape(.rect(cornerRadius: 10, style: .continuous))
            .overlay {
                if !item.ready && !item.failed {
                    RoundedRectangle(cornerRadius: 10, style: .continuous).fill(.black.opacity(0.3))
                    ProgressView().tint(.white)
                } else if item.failed {
                    RoundedRectangle(cornerRadius: 10, style: .continuous).fill(.black.opacity(0.45))
                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.white)
                }
            }
            .overlay(alignment: .topTrailing) {
                Button(action: remove) {
                    Image(systemName: "xmark")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: 20, height: 20)
                        .background(.black.opacity(0.6), in: .circle)
                }
                .padding(3)
                .accessibilityLabel("Remove the picture")
            }
            .accessibilityLabel(item.failed ? "A picture that could not be sent" : "A picture to send")
    }
}

/// The model, its effort and the Claude login, as words with a chevron: one
/// menu, each list ticking what is chosen.
struct ModelMenu: View {
    let setup: AgentSetup
    let picks: AgentPicks
    let pick: (AgentPicks) -> Void

    private var provider: AgentProvider? { setup.provider(picks.provider) }
    private var model: String? { picks.model ?? setup.startingModel(provider) }
    private var effort: String? { picks.effort ?? setup.startingEffort(provider) }

    var body: some View {
        if let provider {
            Menu {
                if !provider.models.isEmpty {
                    Picker("Model", selection: Binding(get: { model ?? "" }, set: { var p = picks; p.model = $0; pick(p) })) {
                        ForEach(provider.models) { option in
                            Text(option.label).tag(option.id)
                        }
                    }
                    .pickerStyle(.inline)
                }
                if !provider.efforts.isEmpty {
                    Picker("Effort", selection: Binding(get: { effort ?? "" }, set: { var p = picks; p.effort = $0; pick(p) })) {
                        ForEach(provider.efforts, id: \.self) { id in
                            Text(AgentSetup.effortName(id)).tag(id)
                        }
                    }
                    .pickerStyle(.inline)
                }
                if provider.isClaude && setup.accounts.count > 1 {
                    Picker("Claude account", selection: Binding(get: { picks.account ?? "" }, set: { var p = picks; p.account = $0.isEmpty ? nil : $0; pick(p) })) {
                        Text("By folder").tag("")
                        ForEach(setup.accounts) { account in
                            Text(account.name).tag(account.id)
                        }
                    }
                    .pickerStyle(.inline)
                }
            } label: {
                HStack(spacing: 5) {
                    Text(setup.modelName(model, provider: provider))
                        .foregroundStyle(Palette.ink)
                    if let effort {
                        Text(AgentSetup.effortName(effort))
                            .foregroundStyle(Palette.muted)
                    }
                    if let account = picks.account, let name = setup.accounts.first(where: { $0.id == account })?.name {
                        Text(name)
                            .foregroundStyle(Palette.muted)
                    }
                    Image(systemName: "chevron.down")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(Palette.faint)
                }
                .font(.subheadline.weight(.medium))
                .lineLimit(1)
                .padding(.horizontal, 8)
                .frame(height: 36)
                .contentShape(.rect)
            }
            .menuOrder(.fixed)
            .accessibilityLabel("Model and effort")
        }
    }
}

/// The camera, for a picture taken now.
struct CameraPicker: UIViewControllerRepresentable {
    let took: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { parent.took(image) }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            parent.dismiss()
        }
    }
}

extension UIImage {
    /// The picture no larger than `maxSide` on its long side, upright.
    func fitted(maxSide: CGFloat) -> UIImage {
        let long = max(size.width, size.height)
        let scale = long > maxSide ? maxSide / long : 1
        let target = CGSize(width: (size.width * scale).rounded(), height: (size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: target, format: format).image { _ in draw(in: CGRect(origin: .zero, size: target)) }
    }
}

/// A picture someone sent, read from the drive with the app's own sign-in.
struct SentImage: View {
    let url: String
    @Environment(DriveSession.self) private var session
    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                Rectangle().fill(Palette.paper3)
                    .overlay(Image(systemName: "photo").foregroundStyle(Palette.faint))
            }
        }
        .frame(width: 120, height: 120)
        .clipShape(.rect(cornerRadius: 14, style: .continuous))
        .task(id: url) {
            guard image == nil, let data = try? await session.client?.imageData(url) else { return }
            image = UIImage(data: data)?.fitted(maxSide: 360)
        }
        .accessibilityLabel("A picture you sent")
    }
}
