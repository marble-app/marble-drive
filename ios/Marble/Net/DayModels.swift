import Foundation

// The day's page and the drive's notices, as the app reads them. Lenient like
// everything in Models.swift: a field the drive adds later is ignored, one it
// never sent is empty, so the app and the drive can be released apart.

/// `GET /drive/day`: the day's page read for Today, and when the next one comes.
struct DayAnswer: Decodable, Equatable {
    var day: Day?
    let path: String?
    /// "06:30": when the drive writes the day, in `zone`.
    let at: String?
    let zone: String?
    /// The day's run is writing the page right now.
    let writing: Bool

    enum CodingKeys: String, CodingKey { case day, path, at, zone, writing }

    init(day: Day?, path: String?, at: String?, zone: String?, writing: Bool) {
        self.day = day
        self.path = path
        self.at = at
        self.zone = zone
        self.writing = writing
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        day = try? c.decode(Day.self, forKey: .day)
        path = try? c.decode(String.self, forKey: .path)
        at = try? c.decode(String.self, forKey: .at)
        zone = try? c.decode(String.self, forKey: .zone)
        writing = (try? c.decode(Bool.self, forKey: .writing)) ?? false
    }

    /// "6:30", as a person says the hour the page comes.
    var atSpoken: String? {
        let parts = (at ?? "").split(separator: ":")
        guard parts.count == 2, let hour = Int(parts[0]), hour < 24, parts[1].count == 2, Int(parts[1]) != nil else { return nil }
        let minute = String(parts[1])
        let h12 = hour % 12 == 0 ? 12 : hour % 12
        let half = hour < 12 ? "am" : "pm"
        return minute == "00" ? "\(h12)\(half)" : "\(h12):\(minute)\(half)"
    }
}

struct Day: Decodable, Equatable {
    let path: String?
    /// YYYY-MM-DD, the day the page is for.
    let date: String
    let title: String
    let app: String?
    let dateLine: String?
    let edition: String?
    let ear: String?
    let greeting: String?
    let summary: String?
    var focus: [DayRow]
    var todos: [DayRow]
    let hours: [DayHours]
    let push: DayPush?
    let rest: [String]
    let palette: DayPalette?
    let brief: DayBrief?
    /// How the day was last read, "page" or "story".
    var read: String? = nil

    enum CodingKeys: String, CodingKey { case path, date, title, app, dateLine, edition, ear, greeting, summary, focus, todos, hours, push, rest, palette, brief, read }

    init(path: String?, date: String, title: String, app: String? = nil, dateLine: String? = nil, edition: String? = nil, ear: String? = nil, greeting: String? = nil, summary: String? = nil, focus: [DayRow] = [], todos: [DayRow] = [], hours: [DayHours] = [], push: DayPush? = nil, rest: [String] = [], palette: DayPalette? = nil, brief: DayBrief? = nil) {
        self.path = path
        self.date = date
        self.title = title
        self.app = app
        self.dateLine = dateLine
        self.edition = edition
        self.ear = ear
        self.greeting = greeting
        self.summary = summary
        self.focus = focus
        self.todos = todos
        self.hours = hours
        self.push = push
        self.rest = rest
        self.palette = palette
        self.brief = brief
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        path = try? c.decode(String.self, forKey: .path)
        date = try c.decode(String.self, forKey: .date)
        title = (try? c.decode(String.self, forKey: .title)) ?? date
        app = try? c.decode(String.self, forKey: .app)
        dateLine = try? c.decode(String.self, forKey: .dateLine)
        edition = try? c.decode(String.self, forKey: .edition)
        ear = try? c.decode(String.self, forKey: .ear)
        greeting = try? c.decode(String.self, forKey: .greeting)
        summary = try? c.decode(String.self, forKey: .summary)
        focus = (try? c.decode([DayRow].self, forKey: .focus)) ?? []
        todos = (try? c.decode([DayRow].self, forKey: .todos)) ?? []
        hours = (try? c.decode([DayHours].self, forKey: .hours)) ?? []
        push = try? c.decode(DayPush.self, forKey: .push)
        rest = (try? c.decode([String].self, forKey: .rest)) ?? []
        palette = try? c.decode(DayPalette.self, forKey: .palette)
        brief = try? c.decode(DayBrief.self, forKey: .brief)
        read = try? c.decode(String.self, forKey: .read)
    }

    /// The page is for today, where the phone is.
    var isToday: Bool { date == Day.ymd(Date()) }

    static func ymd(_ date: Date) -> String {
        let parts = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    /// The hours of one column ("Today", "Tomorrow"), if the page has it.
    func hours(_ name: String) -> [DayHour] { hours.first { $0.day == name }?.items ?? [] }

    mutating func setDone(_ id: String, _ done: Bool) {
        if let i = focus.firstIndex(where: { $0.id == id }) { focus[i].done = done }
        if let i = todos.firstIndex(where: { $0.id == id }) { todos[i].done = done }
    }
}

/// A row the page ticks: one of the day's few things, or a to-do.
struct DayRow: Decodable, Equatable, Identifiable {
    let rowId: String?
    let key: String?
    let title: String
    let why: String?
    let source: String?
    var done: Bool

    var id: String { rowId ?? key ?? title }

    enum CodingKeys: String, CodingKey { case rowId = "id", key, title, why, source, done }

    init(id: String?, key: String? = nil, title: String, why: String? = nil, source: String? = nil, done: Bool = false) {
        self.rowId = id
        self.key = key
        self.title = title
        self.why = why
        self.source = source
        self.done = done
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        rowId = try? c.decode(String.self, forKey: .rowId)
        key = try? c.decode(String.self, forKey: .key)
        title = try c.decode(String.self, forKey: .title)
        why = try? c.decode(String.self, forKey: .why)
        source = try? c.decode(String.self, forKey: .source)
        done = (try? c.decode(Bool.self, forKey: .done)) ?? false
    }
}

struct DayHours: Decodable, Equatable {
    let day: String
    let items: [DayHour]
}

struct DayHour: Decodable, Equatable, Hashable {
    let time: String
    let what: String
}

struct DayPush: Decodable, Equatable {
    let title: String
    let body: String?
}

/// The page's colours, light and dark, as `--bg`, `--ink`, `--accent`… name them.
struct DayPalette: Decodable, Equatable {
    let name: String?
    let light: [String: String]
    let dark: [String: String]?
}

/// What the day's run hands the phone besides the top of the page.
struct DayBrief: Decodable, Equatable {
    let front: [DayStory]?
    let weather: DayWeather?
    let papers: [DayPaper]?
    let ahead: [DayDate]?
    let painting: DayPainting?
}

struct DayStory: Decodable, Equatable, Hashable {
    let kicker: String?
    let head: String
    let dek: String?
    let url: String?
}

struct DayWeather: Decodable, Equatable {
    let city: String?
    let unit: String?
    let now: Double?
    let feels: Double?
    let label: String?
    let sky: String?
    let hi: Double?
    let lo: Double?
    let rain: Double?
    let days: [DayForecast]?
}

struct DayForecast: Decodable, Equatable, Hashable {
    let date: String
    let hi: Double?
    let lo: Double?
    let label: String?
    let sky: String?
    let rain: Double?
}

struct DayPaper: Decodable, Equatable, Hashable {
    let title: String
    let authors: [String]?
    let more: Int?
    let why: String?
    let url: String?
}

struct DayDate: Decodable, Equatable, Hashable {
    let date: String
    let label: String
}

struct DayPainting: Decodable, Equatable {
    let credit: String
    let image: String?
}

// MARK: - Notices

/// Something the drive told this phone (`GET /drive/notices`, `event: notice`).
struct Notice: Decodable, Identifiable, Equatable {
    let id: String
    /// Epoch milliseconds.
    let at: Double
    let kind: String
    let title: String
    let subtitle: String?
    let body: String
    let route: NoticeRoute?
    let thread: String?
    /// "permission" (Allow and Deny on the notification) or "question".
    let category: String?
    /// The ask a permission or question notice answers.
    let ask: NoticeAsk?
    /// Answered since: nothing to show any more.
    let retracted: Bool

    enum CodingKeys: String, CodingKey { case id, at, kind, title, subtitle, body, route, thread, category, ask, retractedAt }

    init(id: String, at: Double, kind: String, title: String, subtitle: String? = nil, body: String, route: NoticeRoute?, thread: String?, category: String? = nil, ask: NoticeAsk? = nil) {
        self.id = id
        self.at = at
        self.kind = kind
        self.title = title
        self.subtitle = subtitle
        self.body = body
        self.route = route
        self.thread = thread
        self.category = category
        self.ask = ask
        self.retracted = false
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        at = (try? c.decode(Double.self, forKey: .at)) ?? Date().timeIntervalSince1970 * 1000
        kind = (try? c.decode(String.self, forKey: .kind)) ?? "reply"
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        subtitle = try? c.decode(String.self, forKey: .subtitle)
        body = (try? c.decode(String.self, forKey: .body)) ?? ""
        route = try? c.decode(NoticeRoute.self, forKey: .route)
        thread = try? c.decode(String.self, forKey: .thread)
        category = try? c.decode(String.self, forKey: .category)
        ask = try? c.decode(NoticeAsk.self, forKey: .ask)
        retracted = (try? c.decode(Double.self, forKey: .retractedAt)) != nil
    }
}

/// Which ask a notice is about: enough to answer it from the notification.
struct NoticeAsk: Decodable, Equatable, Sendable {
    let conversation: String
    let turn: String
    let requestId: String

    init(conversation: String, turn: String, requestId: String) {
        self.conversation = conversation
        self.turn = turn
        self.requestId = requestId
    }

    /// Read back off a delivered notification, pushed (`notice.ask`) or posted (`ask`).
    init?(userInfo: [AnyHashable: Any]) {
        let notice = userInfo["notice"] as? [String: Any]
        guard let raw = (notice?["ask"] ?? userInfo["ask"]) as? [String: Any],
              let turn = raw["turn"] as? String, let requestId = raw["requestId"] as? String else { return nil }
        conversation = raw["conversation"] as? String ?? ""
        self.turn = turn
        self.requestId = requestId
    }

    var userInfo: [String: Any] { ["conversation": conversation, "turn": turn, "requestId": requestId] }
}

/// Where a tap on a notice goes.
struct NoticeRoute: Decodable, Equatable, Hashable {
    var conversation: String?
    var path: String?
    var today: Bool?

    init(conversation: String? = nil, path: String? = nil, today: Bool? = nil) {
        self.conversation = conversation
        self.path = path
        self.today = today
    }

    /// Read back off a delivered notification: a push carries it under
    /// `notice.route`, a notification the app posted under `route`.
    init?(userInfo: [AnyHashable: Any]) {
        let notice = userInfo["notice"] as? [String: Any]
        guard let raw = (notice?["route"] ?? userInfo["route"]) as? [String: Any] else { return nil }
        conversation = raw["conversation"] as? String
        path = raw["path"] as? String
        today = raw["today"] as? Bool
        if conversation == nil && path == nil && today != true { return nil }
    }

    var userInfo: [String: Any] {
        var out: [String: Any] = [:]
        if let conversation { out["conversation"] = conversation }
        if let path { out["path"] = path }
        if let today { out["today"] = today }
        return ["route": out]
    }
}

struct NoticeList: Decodable {
    let notices: [Notice]
    let pushing: Bool

    enum CodingKeys: String, CodingKey { case notices, pushing }

    init(notices: [Notice], pushing: Bool) {
        self.notices = notices
        self.pushing = pushing
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        notices = (try? c.decode([Notice].self, forKey: .notices)) ?? []
        pushing = (try? c.decode(Bool.self, forKey: .pushing)) ?? false
    }
}

/// What the drive says back when a phone registers (`POST /drive/push/devices`).
struct DeviceAnswer: Decodable {
    let pushing: Bool
    let kinds: [String: Bool]?
}
