// Trang Quản trị (Admin) có bản tiếng Anh: văn bản tiếng Việt của các trang Quản trị được thay bằng tiếng Anh khi người dùng không dùng tiếng Việt
// (Thái, Trung, Tây Ban Nha, Bồ Đào Nha cũng thấy tiếng Anh). Cách làm: theo dõi DOM khi đang ở #/admin và dịch từng đoạn chữ theo bảng dưới đây
// (khớp nguyên đoạn, hoặc theo mẫu có chỗ trống). Chữ không có trong bảng (nội dung người dùng, tên nhóm...) được giữ nguyên.
import { getLang } from './i18n.js';

const EXACT = {
  // --- khung trang, các tab ---
  'Quản trị': 'Admin', 'Báo cáo trong nhóm của bạn': 'Reports in your groups',
  'Báo cáo': 'Reports', 'Chủ đề chờ duyệt': 'Topics pending approval', 'Người dùng': 'Users', 'Mod': 'Mods', 'Quốc gia': 'Countries',
  'Dịch tự động': 'Auto translation', 'Thống kê': 'Statistics', 'Nhật ký': 'Activity log', 'Lời chào': 'Greetings',
  // --- hành động xử lý báo cáo, nhật ký ---
  'Bỏ qua (không vi phạm)': 'Dismiss (no violation)', 'Xóa tin nhắn': 'Delete message', 'Tắt tiếng 24 giờ trong nhóm': 'Mute for 24 hours in the group',
  'Xóa khỏi nhóm': 'Remove from group', 'Cảnh cáo': 'Warn', 'Khóa tài khoản tạm thời': 'Temporarily lock account', 'Khóa tài khoản vĩnh viễn': 'Permanently lock account',
  'Tắt tiếng': 'Mute', 'Khóa tạm': 'Temporary lock', 'Khóa vĩnh viễn': 'Permanent lock', 'Mở khóa': 'Unlock', 'Trao quyền mod': 'Grant mod',
  'Thu hồi mod': 'Revoke mod', 'Trao quyền Admin': 'Grant Admin', 'Thu hồi Admin': 'Revoke Admin',
  // --- chủ đề chờ duyệt ---
  'Chờ duyệt': 'Pending', 'Đề xuất bởi': 'Suggested by', 'Người dùng đã xóa': 'Deleted user', 'Duyệt': 'Approve', 'Từ chối': 'Reject',
  'Không có chủ đề nào đang chờ duyệt.': 'No topics are waiting for approval.',
  'Đã duyệt. Chủ đề hiện ở Chủ đề nóng.': 'Approved. The topic now appears in Hot topics.', 'Đã từ chối': 'Rejected',
  'Chủ đề sẽ bị xóa và người đề xuất nhận được thông báo kèm lý do (nếu có).': 'The topic will be deleted and the person who suggested it will be notified, with your reason if you add one.',
  'Lý do (không bắt buộc)': 'Reason (optional)',
  // --- báo cáo ---
  'Nhóm riêng': 'Private group', 'Chat 1-1': '1-on-1 chat', 'Nhóm công khai': 'Public group', 'Người bị báo cáo:': 'Reported user:', 'đã khóa': 'locked',
  'Lý do:': 'Reason:', 'Ảnh bị báo cáo': 'Reported photo', 'Xử lý': 'Handle', 'Không có báo cáo nào đang chờ.': 'No reports are waiting.',
  'Xử lý báo cáo': 'Handle report', 'Người báo cáo sẽ được thông báo khi báo cáo được xử lý.': 'The reporter will be notified when the report is handled.',
  'Hành động': 'Action', 'Số ngày khóa (nếu khóa tạm thời)': 'Days locked (for a temporary lock)',
  'Ghi chú / lý do gửi cho người bị xử lý': 'Note / reason sent to the person being actioned', 'Xác nhận': 'Confirm', 'Đã xử lý báo cáo': 'Report handled',
  // --- người dùng ---
  'Tìm người dùng': 'Search users', 'Tìm theo tên hoặc email': 'Search by name or email', 'Admin hệ thống': 'System Admin', 'Đã khóa': 'Locked',
  'Khóa': 'Lock', 'Không tìm thấy.': 'Not found.',
  'Khóa tài khoản': 'Lock account', 'Loại': 'Type', 'Tạm thời': 'Temporary', 'Vĩnh viễn': 'Permanent', 'Số ngày (nếu tạm thời)': 'Days (if temporary)',
  'Lý do': 'Reason', 'Đã khóa tài khoản': 'Account locked',
  'Bất kỳ người dùng nào cũng được trao quyền; nếu chưa ở trong nhóm sẽ tự được thêm vào. Mod chỉ quản lý được nhóm được giao, không xem được nhóm riêng tư.':
    'Any user can be given this role; if they are not in the group yet they are added automatically. A mod can only manage the assigned group and cannot see private groups.',
  'Trao quyền': 'Grant', 'Đã trao quyền mod': 'Mod rights granted', 'Đã trao quyền Admin': 'Admin rights granted',
  'Admin quản trị toàn hệ thống: xóa tin, xử lý báo cáo, khóa tạm tài khoản, đăng bản tin, trao quyền mod. Admin không được phong Admin khác hay khóa vĩnh viễn.':
    'Admins manage the whole system: delete messages, handle reports, temporarily lock accounts, post news and grant mod rights. Admins cannot appoint other Admins or lock accounts permanently.',
  // --- Admin / Mod ---
  'Chỉ Admin hệ thống mới phong hoặc thu hồi Admin. Phong Admin ở tab "Người dùng" (tìm theo tên hoặc email).':
    'Only the System Admin can appoint or revoke Admins. Appoint Admins in the "Users" tab (search by name or email).',
  'Thu hồi': 'Revoke', 'Thu hồi quyền Admin?': 'Revoke Admin rights?',
  'Người này trở lại người dùng thường (quyền mod ở các nhóm, nếu có, vẫn giữ).': 'This person goes back to being a regular user (any mod rights in groups are kept).',
  'Trao quyền mod cho bất kỳ ai ở tab "Người dùng" (tìm theo tên hoặc email). Mod là tùy chọn cho mỗi nhóm công khai.':
    'Grant mod rights to anyone in the "Users" tab (search by name or email). Having a mod is optional for each public group.',
  'Chưa có mod nào.': 'No mods yet.', 'Thu hồi quyền mod?': 'Revoke mod rights?',
  // --- dịch tự động ---
  'Dịch bản tin tự động (Gemini)': 'Automatic news translation (Gemini)', 'Dịch dự phòng (Groq)': 'Backup translation (Groq)',
  'Chưa có khoá.': 'No key yet.', 'Bản tin chỉ hiện bản gốc, chưa dịch sang ngôn ngữ khác (trừ khi có khoá Groq).': 'News is only shown in its original language and is not translated (unless there is a Groq key).',
  'Khi mọi khoá Gemini lỗi (hết hạn mức, model ngừng...), bản tin sẽ chưa được dịch.': 'When every Gemini key fails (out of quota, model discontinued...), news will not be translated.',
  'Khi đăng bản tin, tiêu đề và nội dung (nội dung đăng công khai, không kèm dữ liệu người dùng) được gửi tới Google Gemini để nhận diện ngôn ngữ và dịch. Khoá nhập ở đây được ưu tiên hơn biến môi trường trên máy chủ.':
    'When news is posted, its title and content (public content, no user data) are sent to Google Gemini to detect the language and translate. Keys entered here take priority over the environment variable on the server.',
  'Groq chỉ được dùng khi mọi khoá Gemini lỗi hoặc chưa có khoá Gemini. Khi đó tiêu đề và nội dung bản tin (nội dung công khai, không kèm dữ liệu người dùng) được gửi tới Groq để dịch.':
    'Groq is only used when every Gemini key fails or there is no Gemini key. In that case the news title and content (public content, no user data) are sent to Groq to translate.',
  'Đã có khoá': 'Key saved', 'nhập trong trang này': 'entered on this page',
  'Để trống nếu không đổi khoá': 'Leave empty to keep the current keys', 'Dán khoá API vào đây, nhiều khoá thì mỗi dòng một khoá': 'Paste your API key here; for several keys put one per line',
  'Thêm vào các khoá đang có (bỏ chọn để thay toàn bộ)': 'Add to existing keys (untick to replace them all)',
  'Model (không bắt buộc)': 'Model (optional)', 'Để trống để dùng model mặc định. Model bị ngừng thì máy chủ tự chọn model khác.': 'Leave empty to use the default model. If a model is discontinued the server picks another one automatically.',
  'Lưu và kiểm tra': 'Save and test', 'Kiểm tra khoá': 'Test keys', 'Dịch tất cả bài chưa dịch': 'Translate all untranslated posts', 'Xóa khoá': 'Delete keys',
  'Chưa nhận ra khoá nào': 'No keys recognised yet', 'Đang kiểm tra...': 'Testing...', 'Chưa có thay đổi nào để lưu.': 'There are no changes to save.',
  'Đã lưu khoá': 'Key saved', 'Đã lưu nhưng khoá chưa dùng được': 'Saved, but the key cannot be used yet', 'Không còn bài nào cần dịch.': 'Nothing left to translate.',
  'Các khoá còn lại vẫn được dùng.': 'The remaining keys are still used.', 'Đã xóa khoá': 'Key deleted',
  'Khi Gemini lỗi, bản tin sẽ không còn được dịch dự phòng. Bản dịch đã có vẫn giữ nguyên.': 'When Gemini fails, news will no longer get a backup translation. Existing translations are kept.',
  'Bản tin mới sẽ không được dịch bằng Gemini nữa (nếu không còn khoá trong biến môi trường). Bản dịch đã có vẫn giữ nguyên.':
    'New news posts will no longer be translated with Gemini (if there is no key left in the environment variable). Existing translations are kept.',
  'dùng được': 'works', 'lỗi không rõ': 'unknown error', 'Chưa có khoá': 'No key yet',
  'Không tìm thấy model, hãy kiểm tra tên model': 'Model not found, check the model name',
  'Khoá không hợp lệ hoặc đã bị thu hồi': 'The key is invalid or has been revoked',
  'Khoá không hợp lệ hoặc chưa bật Gemini API cho khoá này': 'The key is invalid or the Gemini API is not enabled for it',
  'Hết hạn mức hoặc gọi quá nhanh, thử lại sau': 'Out of quota or called too fast, try again later',
  // --- quốc gia ---
  'Quốc gia trên thế giới': 'Countries of the world',
  'Mọi quốc gia đều mở cho mọi người: ai cũng chọn được khi đăng ký và trong Cài đặt. Mỗi nước có nhóm chat cấp quốc gia và nhóm theo tỉnh/thành; nhóm chỉ được tạo khi có người chọn nơi đó.':
    'Every country is open to everyone: anyone can pick it when signing up and in Settings. Each country has a country-level chat group and groups by province/city; a group is only created when someone picks that place.',
  'Thành quốc: chỉ cấp quốc gia': 'City-state: country level only',
  // --- nhật ký ---
  'Chưa có hành động nào.': 'No actions yet.',
  // --- emoji ---
  'Emoji tùy chỉnh': 'Custom emoji', 'Mọi người dùng đều dùng được. Chỉ Admin thêm, đổi tên, ẩn và xóa.': 'Everyone can use them. Only Admins can add, rename, hide and delete.',
  'Thêm emoji': 'Add emoji', 'Tìm theo tên': 'Search by name', 'Tìm emoji theo tên': 'Search emoji by name', '(đang ẩn)': '(hidden)', 'Sửa': 'Edit', 'Hiện': 'Show', 'Ẩn': 'Hide', 'Xóa': 'Delete',
  'Chưa có emoji nào.': 'No emoji yet.',
  'Xóa emoji: tin cũ hiện lại chữ :tên:, react bằng emoji đó biến mất. Ẩn emoji: mất khỏi bảng chọn nhưng tin cũ vẫn hiện hình.':
    'Deleting an emoji: old messages show the :name: text again and reactions with it disappear. Hiding an emoji: it disappears from the picker but old messages still show the image.',
  'Ảnh (PNG, JPG, GIF hoặc WebP)': 'Image (PNG, JPG, GIF or WebP)', 'Ảnh tĩnh được tự cắt vuông và thu về 128 × 128. Ảnh GIF động giữ nguyên, tối đa 256 KB.': 'Still images are cropped square and resized to 128 × 128. Animated GIFs are kept as they are, up to 256 KB.',
  'Tên emoji': 'Emoji name', 'Chữ thường không dấu, số và dấu gạch dưới, 2 đến 32 ký tự. Người dùng gõ :tên: để dùng.': 'Lowercase letters without accents, digits and underscores, 2 to 32 characters. Users type :name: to use it.',
  'Hủy': 'Cancel', 'Emoji chỉ nhận ảnh PNG, JPG, GIF hoặc WebP': 'Emoji only accept PNG, JPG, GIF or WebP images', 'Xem trước': 'Preview',
  'Đổi tên emoji': 'Rename emoji', 'Tên mới': 'New name', 'Tin cũ dùng tên cũ sẽ hiện lại thành chữ.': 'Old messages using the old name will show as text again.', 'Lưu': 'Save',
  'Tin cũ sẽ hiện lại chữ :tên:, react bằng emoji này biến mất. Tên được giữ 30 ngày.': 'Old messages will show the :name: text again and reactions with this emoji disappear. The name is reserved for 30 days.',
  'Đã xóa emoji': 'Emoji deleted',
  // --- game (Muay Thai) ---
  'Ảnh được cắt vuông, thu nhỏ rồi vẽ tròn lên đầu võ sĩ trong game Muay Thai. Đổi xong có hiệu lực ngay, người chơi chỉ cần mở lại màn game.':
    'Photos are cropped square, resized and drawn as a circle on the fighter\'s head in the Muay Thai game. Changes take effect immediately; players only need to reopen the game screen.',
  'Nhân vật': 'Characters', 'Đổi ảnh': 'Change photo', 'Chọn ảnh': 'Choose photo', 'Bỏ': 'Remove', 'Bỏ ảnh': 'Remove photo',
  'Ảnh mặc định cho người dùng chưa có avatar': 'Default photo for users without an avatar', 'Đang dùng ảnh này.': 'This photo is in use.',
  'Chưa đặt: người dùng chưa có avatar hiện chữ viết tắt trên nền màu.': 'Not set: users without an avatar show their initials on a colored background.',
  'Chỉ nhận ảnh PNG, JPG, GIF hoặc WebP': 'Only PNG, JPG, GIF or WebP images are accepted', 'Đã đổi ảnh': 'Photo changed', 'Bỏ ảnh?': 'Remove photo?',
  'Nhân vật/người dùng sẽ hiện chữ viết tắt thay cho ảnh.': 'The character/user will show initials instead of a photo.', 'Đã bỏ ảnh': 'Photo removed',
  // --- thống kê: tên trang ---
  'Chat nhóm': 'Group chat', 'Bản tin': 'News', 'Chủ đề nóng': 'Hot topics', 'Thăng cấp': 'Level up', 'Cửa hàng xu tím': 'Purple coin shop', 'Danh hiệu': 'Titles',
  'Cài đặt': 'Settings', 'Tất cả chủ đề': 'All topics', 'Khám phá nhóm': 'Discover groups', 'Bạn bè': 'Friends', 'Công cụ': 'Tools', 'Danh sách lỗi': 'Bug list',
  'Chào thành viên mới': 'Welcome new members', 'Nuôi thú': 'Pets', 'Tham gia bằng link': 'Join by link', 'Khác': 'Other',
  // --- thống kê ---
  'Tất cả': 'All', 'Đã đăng ký': 'Registered', 'Khách': 'Guests', 'Đăng ký': 'Registered',
  'So sánh khách và người dùng đã đăng ký': 'Guests compared with registered users',
  'DAU hôm nay': 'DAU today', 'WAU (7 ngày)': 'WAU (7 days)', 'MAU (30 ngày)': 'MAU (30 days)', 'Lượt xem hôm nay': 'Views today',
  'Lượt xem/người/ngày': 'Views per user per day', 'Thời gian/người/ngày': 'Time per user per day',
  'Người dùng hoạt động mỗi ngày: đăng ký và khách': 'Active users per day: registered and guests',
  'Khách đăng nhập hoặc đăng ký trong cùng ngày chỉ được tính một lần, ở nhóm đăng ký. Cột "Tất cả" là số người khác nhau, không cộng trùng.':
    'A guest who logs in or registers on the same day is counted once, in the registered group. The "All" column is the number of distinct people, with no double counting.',
  'Người dùng đăng ký mới': 'New registered users', 'Hôm nay': 'Today', '7 ngày gần nhất': 'Last 7 days', '30 ngày gần nhất': 'Last 30 days', 'Tổng số tài khoản': 'Total accounts',
  'Đăng ký mới mỗi ngày': 'New sign-ups per day',
  'Đang online ngay bây giờ': 'Online right now', 'Người đang online': 'People online', 'khách và người dùng đã đăng ký': 'guests and registered users',
  'Số người đang xem từng trang': 'People viewing each page', 'Chưa có ai đang xem trang nào.': 'Nobody is viewing any page right now.',
  'Tính người xem trong 45 giây gần nhất (đóng tab hoặc ẩn tab thì rời khỏi số này). "Đã đăng ký" gồm cả người đang mở app ở chế độ nền. Số này không lưu lại và tự làm mới khi bạn tải lại trang Thống kê.':
    'Counts viewers in the last 45 seconds (closing or hiding the tab removes someone from this number). "Registered" also includes people with the app open in the background. This number is not stored and refreshes when you reload the Statistics page.',
  'Xem số liệu của': 'Show figures for', 'Khoảng thời gian': 'Time range',
  'DAU trung bình 7 ngày': 'DAU 7-day average', 'Hoạt động trong 7 ngày (WAU)': 'Active in 7 days (WAU)', 'Hoạt động trong 30 ngày (MAU)': 'Active in 30 days (MAU)',
  'Thời gian trên app, trung bình mỗi người mỗi ngày': 'Time on the app, average per person per day', 'Lượt xem trang hôm nay': 'Page views today',
  'Lượt xem trang mỗi ngày': 'Page views per day', 'Thời gian trên app (trung bình mỗi người dùng hoạt động)': 'Time on the app (average per active user)',
  'Thời gian trung bình mỗi người mỗi ngày': 'Average time per person per day', 'Người dùng hoạt động mỗi ngày': 'Active users per day',
  'Heatmap giờ cao điểm': 'Peak-hours heatmap', 'Chỉ số heatmap': 'Heatmap metric', 'Lượt xem': 'Views', 'Ít': 'Low', 'Nhiều': 'High',
  'người hoạt động': 'active users', 'lượt xem': 'views', 'Giờ cao điểm:': 'Peak hour:',
  'Chưa đủ dữ liệu để xác định giờ cao điểm. Giá trị là trung bình mỗi ngày trong khoảng đã chọn.': 'Not enough data to find the peak hour. Values are daily averages over the selected period.',
  'Trang được xem nhiều nhất': 'Most viewed pages', 'Trang': 'Page', 'Tỷ lệ': 'Share', 'Thời gian': 'Time', 'Chưa có dữ liệu.': 'No data yet.',
  'Nhóm và chủ đề xem nhiều nhất': 'Most viewed groups and topics', 'Nhóm': 'Group', 'Số liệu theo ngày': 'Daily figures', 'Ngày': 'Day', 'Mới': 'New', 'TB/người': 'Avg/user',
  'T2': 'Mon', 'T3': 'Tue', 'T4': 'Wed', 'T5': 'Thu', 'T6': 'Fri', 'T7': 'Sat', 'CN': 'Sun',
  'hôm qua': 'yesterday', '7 ngày trước đó': 'the previous 7 days', '30 ngày trước đó': 'the previous 30 days', 'khi bật tính năng': 'the feature was turned on',
  // --- thống kê: Bản đồ JKR, DAU theo nước ---
  'Bản đồ JKR': 'JKR map', 'Vùng bản đồ': 'Map region', 'Đăng nhập': 'Log in', 'Đăng ký tài khoản': 'Sign up', 'Thế giới': 'World', 'Châu Á': 'Asia', 'Đông Nam Á': 'Southeast Asia',
  'Số JKR theo nước': 'JKRs by country', 'Nước': 'Country', 'chưa có JKR': 'no JKRs yet', 'Không tải được bản đồ': 'Could not load the map',
  'Tính theo nước mỗi người chọn khi đăng ký (không tính tài khoản đã xóa). Màu đậm dần theo số JKR, thang logarit để các nước ít người vẫn phân biệt được. Nước quá nhỏ trên bản đồ được đánh dấu bằng chấm tròn.':
    'Based on the country each person picked at sign-up (deleted accounts are not counted). The colour gets darker with more JKRs, on a logarithmic scale so countries with few people can still be told apart. Countries too small to see on the map are marked with a dot.',
  'DAU theo nước': 'DAU by country', 'Tỷ lệ người dùng hoạt động mỗi ngày theo nước': 'Share of daily active users by country', 'Các nước còn lại': 'Other countries',
  // --- thống kê: chuyển đổi ---
  'Chuyển đổi: khách tạo tài khoản': 'Conversion: guests creating an account', 'Tỉ lệ chuyển đổi hôm nay': 'Conversion rate today',
  'Khách mới': 'New guests', 'Khách đăng nhập tài khoản cũ': 'Guests who logged in to an existing account', 'không tính vào chuyển đổi': 'not counted as conversions',
  'Tỉ lệ chuyển đổi theo ngày khách vào lần đầu': 'Conversion rate by day of first visit', 'Tỉ lệ chuyển đổi mỗi ngày': 'Conversion rate per day',
  'Chuyển đổi theo ngày': 'Conversion by day', 'Tỉ lệ': 'Rate',
  'Tính theo người: một người dùng nhiều trình duyệt (ví dụ Safari và app trên màn hình chính iPhone) chỉ tính một lần khi đã đăng nhập. Khách được tính vào ngày đầu tiên vào app; "đăng ký" là tạo tài khoản từ ngày đó trở đi, kể cả những ngày sau. Khách chưa đăng ký mà dùng nhiều trình duyệt có thể bị đếm nhiều lần.':
    'Counted per person: someone using several browsers (for example Safari and the iPhone home-screen app) is counted once after logging in. A guest is counted on their first day in the app; "registered" means they created an account on that day or later. A guest who has not registered and uses several browsers may be counted more than once.',
  // --- thống kê: game Cây Tình Yêu ---
  'Game Cây Tình Yêu': 'Love Tree game', 'Mở game hôm nay (DAU)': 'Opened the game today (DAU)', 'Thả tim hôm nay': 'Gave a heart today',
  'Mở game trong 7 ngày': 'Opened the game in 7 days', 'Mở game trong 30 ngày': 'Opened the game in 30 days',
  'Người mở game mỗi ngày': 'People opening the game per day', 'Người mở game Cây Tình Yêu mỗi ngày': 'People opening the Love Tree game per day',
  'Người thả tim mỗi ngày': 'People giving a heart per day', 'Cây Tình Yêu theo ngày': 'Love Tree by day', 'Mở game': 'Opened', 'Thả tim': 'Hearts', 'Lượt mở': 'Opens',
  'Tính theo người, ngày theo giờ Bangkok (GMT+7). "Mở game" = có vào trang Cây Tình Yêu trong ngày; "Thả tim" = có thả tim trong ngày. Ghi chính xác từ 5/12/2026; số liệu trước đó dựng lại từ dữ liệu cây nên chỉ là ước tính.':
    'Counted per person; days follow Bangkok time (GMT+7). "Opened" = visited the Love Tree page that day; "Hearts" = gave a heart that day. Recorded exactly since 5/12/2026; earlier figures are rebuilt from tree data, so they are only estimates.',
  // --- thống kê: tỉ lệ thoát ---
  'Tỉ lệ thoát hôm nay': 'Bounce rate today', 'Thoát hoặc không thao tác hôm nay': 'Bounced or no interaction today',
  'Tỉ lệ thoát mỗi ngày (chỉ xem 1 trang)': 'Bounce rate per day (viewed only 1 page)', 'Tỉ lệ thoát mỗi ngày': 'Bounce rate per day', 'Thoát': 'Bounce',
  'Tỉ lệ thoát = số người cả ngày chỉ xem 1 trang chia cho số người hoạt động trong ngày. "Thoát hoặc không thao tác" tính thêm người mở nhiều trang nhưng không chạm, cuộn hay gõ gì (có thể chỉ đọc). Khách đăng ký hoặc đăng nhập trong ngày được tính ở nhóm đăng ký.':
    'Bounce rate = people who viewed only 1 page all day, divided by the people active that day. "Bounced or no interaction" also counts people who opened several pages but never tapped, scrolled or typed (they may just be reading). Guests who register or log in during the day are counted as registered.',
};
const DAYS = { 'Thứ hai': 'Monday', 'Thứ ba': 'Tuesday', 'Thứ tư': 'Wednesday', 'Thứ năm': 'Thursday', 'Thứ sáu': 'Friday', 'Thứ bảy': 'Saturday', 'Chủ nhật': 'Sunday' };
const DAY_RE = Object.keys(DAYS).join('|');
const WHO = { 'Khách': 'Guests', 'Người dùng đã đăng ký': 'Registered users', 'Khách và người dùng': 'Guests and registered users' };
const WHO_RE = Object.keys(WHO).join('|');
const SEGS = { 'Tất cả': 'All', 'Đã đăng ký': 'Registered', 'Khách': 'Guests' };

// Mẫu có chỗ trống: [regex, chuỗi thay (có $1...) hoặc hàm trả về chuỗi / null (bỏ qua)]. Thứ tự quan trọng: mẫu cụ thể trước.
const RULES = [
  [/^Từ chối "(.*)"\?$/, 'Reject "$1"?'],
  [/^Đề xuất bởi (.*)$/, 'Suggested by $1'],
  [/^· Người báo cáo: (.*)$/, '· Reported by: $1'],
  [/^Trao quyền mod cho (.*)$/, 'Grant mod rights to $1'],
  [/^Trao quyền Admin cho (.*)\?$/, 'Grant Admin rights to $1?'],
  [/^Mod của (.*)$/, 'Mod of $1'],
  [/^Xóa khoá ••••(.*)\?$/, 'Delete key ••••$1?'],
  [/^Xóa cả (\d+) khoá (.*)\?$/, 'Delete all $1 $2 keys?'],
  [/^Xóa khoá (Gemini|Groq)\?$/, 'Delete the $1 key?'],
  [/^Xóa (:[a-z0-9_]+:)\?$/, 'Delete $1?'],
  [/^Xóa (:[a-z0-9_]+:)$/, 'Delete $1'],
  [/^Đổi tên (:?[a-z0-9_]+:?)$/, 'Rename $1'],
  [/^Bỏ ảnh của (.*)$/, 'Remove photo of $1'],
  [/^Đã thêm (:.*:)$/, 'Added $1'],
  [/^Đã dùng (\d+) phần trăm$/, '$1 percent used'],
  [/^(\d+) KB, hợp lệ$/, '$1 KB, valid'],
  [/^Ảnh nặng (\d+) KB, vượt mức 256 KB\. Hãy chọn ảnh nhỏ hơn\.$/, 'The image is $1 KB, over the 256 KB limit. Please choose a smaller image.'],
  [/^(?:Thêm bởi (.*) · )?(.*) · dùng ([\d.,]+) lần$/, (_m, by, d, n) => `${by ? `Added by ${by} · ` : ''}${d} · used ${n} times`],
  [/^Đã có (\d+) khoá$/, '$1 keys saved'],
  [/^(\d+) khoá$/, '$1 keys'],
  [/^(\d+)\/(\d+) khoá hoạt động\.$/, '$1/$2 keys working.'],
  [/^· nguồn: (.*) · model:$/, (_m, s) => `· source: ${tx(s) !== s ? tx(s) : s.replace(/^biến môi trường (.*) trên máy chủ$/, 'environment variable $1 on the server')} · model:`],
  [/^\(tự chọn vì$/, '(auto-selected because'],
  [/^không còn dùng được\)(?: · cập nhật (.*))?$/, (_m, w) => `is no longer available)${w ? ` · updated ${w}` : ''}`],
  [/^· cập nhật (.*)$/, '· updated $1'],
  [/^Khoá API (Gemini|Groq) \(một hoặc nhiều khoá, dán liền nhau cũng được\)$/, '$1 API key (one or several keys; pasting them together also works)'],
  [/^Tạo khoá tại (.*)\. Nhiều khoá thì máy chủ dùng xoay vòng, khoá hết hạn mức sẽ tự chuyển sang khoá khác\. Khoá được mã hoá khi lưu và không bao giờ hiện lại trên trang này \(chỉ hiện 4 ký tự cuối\)\.$/,
    (_m, w) => `Create a key at ${w.replace('khoá bắt đầu bằng', 'keys start with')}. With several keys the server rotates through them and switches to another key when one runs out of quota. Keys are encrypted when stored and are never shown again on this page (only the last 4 characters).`],
  [/^Nhận ra$/, 'Recognised'],
  [/^(.*) \(mặc định\)$/, '$1 (default)'],
  [/^Khoá hoạt động, (.*) đã trả lời\.$/, 'The key works; $1 responded.'],
  [/^Chưa dùng được: (.*)$/, (_m, r) => `Not usable: ${txErr(r)}`],
  [/^: dùng được(.*)$/, ': works$1'],
  [/^: (.+)$/, (_m, r) => { const o = txErr(r); return o !== r ? `: ${o}` : null; }], // lý do khoá lỗi trong danh sách kiểm tra từng khoá
  [/^(.*) đang quá tải hoặc lỗi máy chủ, thử lại sau$/, '$1 is overloaded or has a server error, try again later'],
  [/^(.*) không phản hồi kịp$/, '$1 did not respond in time'],
  [/^Không kết nối được tới (.*)$/, 'Could not connect to $1'],
  [/^Đã xếp hàng dịch (\d+) bài chưa dịch \((\d+) bản tin, (\d+) bài Admin ở Chủ đề nóng(?:, (\d+) chủ đề)?\)\. Dịch ở nền, khoảng 4 giây mỗi bài(?:, xong sau chừng (\d+) phút)?\.$/,
    (_m, q, n, p, t, mn) => `Queued ${q} untranslated items for translation (${n} news, ${p} Admin posts in Hot topics${t ? `, ${t} topics` : ''}). Translation runs in the background, about 4 seconds per item${mn ? `, done in about ${mn} minutes` : ''}.`],
  [/^(\d+)\/(\d+) nhóm tỉnh\/thành đã tạo$/, '$1/$2 province/city groups created'],
  [/^Danh sách rút gọn: Việt Nam, Đông Nam Á \(có cả tỉnh\/thành\) và các nước đã có thành viên \(chỉ cấp quốc gia\)\. Tổng cộng (\d+) quốc gia có thể chọn\. Số bên phải là số thành viên của nhóm quốc gia\. Nhóm quốc gia và nhóm tỉnh\/thành của các nước ngoài Việt Nam chỉ được tạo khi có người đầu tiên chọn nơi đó\.$/,
    'Short list: Vietnam, Southeast Asia (with provinces/cities) and countries that already have members (country level only). $1 countries in total can be chosen. The number on the right is the number of members in the country group. Country and province/city groups for countries outside Vietnam are only created when the first person picks that place.'],
  // thống kê
  [/^(.*): cao nhất (.+), trung bình (.+) mỗi ngày$/, (_m, l, a, b) => `${tx(l)}: peak ${tx(a)}, average ${tx(b)} per day`],
  [/^Người dùng đăng ký và khách hoạt động mỗi ngày, cao nhất (\d+) người$/, 'Registered users and guests active per day, peak $1 people'],
  [/^(\d\d\/\d\d): (\d+) đăng ký$/, '$1: $2 registered'],
  [/^(\d\d\/\d\d): (\d+) khách$/, '$1: $2 guests'],
  [/^(Tất cả|Đã đăng ký|Khách): hoạt động mỗi ngày$/, (_m, s) => `${SEGS[s]}: active per day`],
  [new RegExp(`^(${DAY_RE}), (\\d\\d:00 - \\d\\d:00): ([\\d.,]+) (người hoạt động|lượt xem)$`), (_m, d, h, n, u) => `${DAYS[d]}, ${h}: ${n} ${tx(u)}`],
  [/^Bản đồ nhiệt theo giờ, cao nhất ([\d.,]+) (người hoạt động|lượt xem)$/, (_m, n, u) => `Hourly heatmap, peak ${n} ${tx(u)}`],
  [new RegExp(`^(${DAY_RE}), (\\d\\d:00) đến (\\d\\d:00)$`), (_m, d, a, b) => `${DAYS[d]}, ${a} to ${b}`],
  [/^\(trung bình (.*) người hoạt động\)\. Giá trị là trung bình mỗi ngày trong khoảng đã chọn\.$/, '(average $1 active users). Values are daily averages over the selected period.'],
  [new RegExp(`^(${WHO_RE}) hoạt động hôm nay \\(DAU\\)$`), (_m, w) => `${WHO[w]} active today (DAU)`],
  [/^(bằng|tăng (\d+)|giảm (\d+)) so với (.*?)( · (\d+)% tổng số tài khoản)?$/, (_m, c, up, down, label, _x, pct) => `${up ? `up ${up}` : down ? `down ${down}` : 'same'} compared with ${tx(label)}${pct ? ` · ${pct}% of all accounts` : ''}`],
  [/^trên ([\d.,]+) tài khoản$/, 'out of $1 accounts'],
  [/^([\d.,]+) lượt trong (\d+) ngày · ([\d.,]+) lượt\/người\/ngày$/, '$1 views in $2 days · $3 views/user/day'],
  [/^Lượt xem \((\d+) ngày\)$/, 'Views ($1 days)'],
  [/^Tổng thời gian trên app \((\d+) ngày\)$/, 'Total time on the app ($1 days)'],
  [/^(\d+) ngày$/, '$1 days'],
  // Bản đồ JKR, DAU theo nước
  [/^Bản đồ số JKR theo nước: ([\d.,]+) nước có JKR, nhiều nhất (.*)$/, (_m, n, x) => `Map of JKRs by country: ${n} countries with JKRs, the most: ${x === 'chưa có' ? 'none yet' : x}`],
  [/^([\d.,]+) nước có JKR, tổng ([\d.,]+) tài khoản\. Chạm vào một nước để xem số JKR\.$/, '$1 countries with JKRs, $2 accounts in total. Tap a country to see its number of JKRs.'],
  [/^Xếp hạng các nước \((\d+)\)$/, 'Country ranking ($1)'],
  [/^Xem thêm (\d+) nước$/, 'Show $1 more countries'],
  [/^Chỉ tính người dùng đã đăng ký, theo nước chọn khi đăng ký; khách không có thông tin nước nên không tính\. Tỷ lệ = phần trăm của tổng lượt "một người trong một ngày" trong khoảng đó \(hôm nay: ([\d.,]+), (\d+) ngày: ([\d.,]+), (\d+) ngày: ([\d.,]+)\)\. Cột "Hôm nay" là số người và tỷ lệ\. Ngày theo giờ Bangkok \(GMT\+7\)\.$/,
    'Registered users only, by the country picked at sign-up; guests have no country, so they are not counted. Share = percentage of all "one person on one day" counts in that period (today: $1, $2 days: $3, $4 days: $5). The "Today" column shows the number of people and the share. Days follow Bangkok time (GMT+7).'],
  // chuyển đổi, Cây Tình Yêu, tỉ lệ thoát
  [/^Tỉ lệ chuyển đổi \((\d+) ngày\)$/, 'Conversion rate ($1 days)'],
  [/^([\d.,]+) \/ ([\d.,]+) khách đã tạo tài khoản$/, '$1 / $2 guests created an account'],
  [/^([\d.,]+) \/ ([\d.,]+) khách mới hôm nay$/, '$1 / $2 new guests today'],
  [/^lần đầu vào app trong (\d+) ngày$/, 'first visit within $1 days'],
  [/^hôm qua ([\d.,]+)$/, 'yesterday $1'],
  [/^([\d.,]+) người đã từng chơi$/, '$1 people have played'],
  [/^Tỉ lệ thoát \((\d+) ngày\)$/, 'Bounce rate ($1 days)'],
  [/^Thoát hoặc không thao tác \((\d+) ngày\)$/, 'Bounced or no interaction ($1 days)'],
  [/^chỉ xem 1 trang · (.+) trong (\d+) ngày$/, 'viewed only 1 page · $1 over $2 days'],
  [/^1 trang hoặc không chạm, cuộn, gõ · (.+) trong (\d+) ngày$/, '1 page, or no tap, scroll or typing · $1 over $2 days'],
  [/^Thống kê tính từ (.*), gồm cả khách và người dùng đã đăng ký\. Thời gian chỉ tính khi bạn đang mở app và có thao tác, ngừng tính sau 3 phút không thao tác\. Giờ theo múi giờ Việt Nam\.$/,
    (_m, d) => `Statistics counted since ${tx(d)}, for both guests and registered users. Time is only counted while the app is open and in use, and stops after 3 minutes without activity. Times are in Vietnam time (UTC+7).`],
  [/^Thống kê tính từ (.*), chỉ gồm người đã đăng nhập \(chưa tính khách\)\. Thời gian chỉ tính khi bạn đang mở app và có thao tác, ngừng tính sau 3 phút không thao tác\. Giờ theo múi giờ Việt Nam\.$/,
    (_m, d) => `Statistics counted since ${tx(d)}, only for logged-in users (guests are not counted yet). Time is only counted while the app is open and in use, and stops after 3 minutes without activity. Times are in Vietnam time (UTC+7).`],
];
// các cụm thời gian của stats.js (fmtDur) có thể nằm trong câu dài hơn: thay riêng từng cụm
const INLINE = [[/(\d+) giờ/g, '$1 h'], [/(\d+) phút/g, '$1 min'], [/(\d+) giây/g, '$1 s']];

// lời báo lỗi của nhà cung cấp AI: [model] + câu lỗi đã biết + (Google: chi tiết)
const txErr = (r) => { const m = r.match(/^(\[[^\]]+\] )?(.*?)( \((?:Google|Groq): .*\))?$/s); return m ? `${m[1] || ''}${tx(m[2])}${m[3] || ''}` : tx(r); };
export function tx(s) {
  const t = s.trim();
  if (!t || !/[^\x00-\x7f]|[a-zA-Z]/.test(t)) return s;
  const lead = s.slice(0, s.length - s.trimStart().length), trail = s.slice(s.trimEnd().length);
  let out = EXACT[t];
  if (out === undefined) {
    for (const [re, to] of RULES) {
      const m = t.match(re);
      if (!m) continue;
      const r = typeof to === 'function' ? to(...m) : t.replace(re, to);
      if (r != null) { out = r; break; }
    }
  }
  if (out === undefined && /(giờ|phút|giây)/.test(t)) {
    let r = t;
    for (const [re, to] of INLINE) r = r.replace(re, to);
    if (r !== t) out = r;
  }
  return out === undefined ? s : lead + out + trail;
}

const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'INPUT']);
function translateTree(root) {
  if (root.nodeType === 3) { const v = tx(root.nodeValue); if (v !== root.nodeValue) root.nodeValue = v; return; }
  if (root.nodeType !== 1) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => (n.nodeType === 1 && SKIP.has(n.tagName) && !n.hasAttributes() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const touchAttrs = (el) => { for (const a of ATTRS) { const v = el.getAttribute?.(a); if (v) { const o = tx(v); if (o !== v) el.setAttribute(a, o); } } };
  touchAttrs(root);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === 3) {
      if (n.parentElement && (n.parentElement.closest('textarea') || n.parentElement.tagName === 'CODE')) continue; // nội dung người dùng / khoá / tên model: giữ nguyên
      const v = tx(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v;
    } else touchAttrs(n);
  }
}

const onAdmin = () => location.hash.startsWith('#/admin');
export function initAdminEn() {
  const obs = new MutationObserver((records) => {
    if (getLang() === 'vi' || !onAdmin()) return;
    for (const r of records) for (const n of r.addedNodes) translateTree(n);
  });
  obs.observe(document.body, { childList: true, subtree: true });
}
