# Tab

**Mở.** Trang này có thanh tab và luật chung; mỗi tab có trang riêng. Trang này sẽ có thanh tab,
mỗi tab theo loại (Media, Notifications, Transfers, Timer, Calendar…) và các tab standalone
(Clipboard), mỗi cái một trang theo cùng khuôn với các phần khác.

Đã chốt đến giờ (ở [Expanded](../expanded/index.vi.md)): thanh tab cao 32, cách mép trên 12, bo 16
đồng tâm với góc 28. Home ở [trang riêng](../home/index.vi.md). Hành vi của thanh tab (tab nào có, mở ở đâu) ở SPEC §2b.

**Thanh tab** (Ethan, 2026-11-13, **Chốt**): Home · Media · Notifications · Calendar · Device, rồi
các tab chỉ hiện khi có activity (Claude Code, Transfers…) ở chỗ kế cuối, slot cuối luôn là tab
chọn từ ⋯ (Clipboard khi chưa chọn), Timer trong ⋯. Device là mục M4 riêng, chỉ thiết kế và hiển thị tab (từng phần có mục implement riêng): ba nhóm Máy này (pin,
chế độ nguồn), Không dây (Bluetooth, điện thoại như một thiết bị: pin, tìm máy; cuộc gọi, tin nhắn, Grab… ở tab Phone riêng), Đang cắm (USB, màn hình, tai nghe). **Chốt**

**Tab Điện thoại** (Ethan, 2026-11-18, **Chốt**): trong ⋯ như Hẹn giờ, tự lên thanh tab (trước slot)
khi đang có cuộc gọi; bấm ô điện thoại ở Home mở nó. Nội dung ở [Thiết bị](../device/index.vi.md)
"Cuộc gọi và tab Điện thoại".

## Từng tab

- [Media](../media/index.vi.md) — thẻ như Home, chip cho nhiều player, nút và thanh luôn đủ.
- [Thiết bị](../device/index.vi.md) — mỗi nhóm một cột (Máy này, Không dây, Đang cắm), "+N" khi nhiều.
- Clipboard — ở dưới, "Tab Clipboard".

## Chi tiết sự kiện

![Trang sự kiện trong tab Lịch: có link họp, cuộn xuống, không có link; chấm màu của lịch](images/event.vi.png)

*Ethan, 2026-11-20 (mục M4 "Event details in the Calendar tab"), theo trang sự kiện của Google Calendar.*

- **Mở**: bấm một sự kiện trong tab Lịch thì cột phải thành trang của nó, tháng vẫn ở trái. ‹ hay Esc: về
  danh sách; chọn ngày khác: danh sách ngày đó. Trang dài thì cuộn trong cột. **Chốt**
- **Trang** (như Google Calendar, mỗi hàng một icon 16 `fg-muted` ở cột trái, chỉ hiện khi có): ô màu 12 của
  lịch và tiêu đề (16, 700), ngày giờ (`fg-muted`); **Join …** (nút chính `fill-inverse`) và Chép link (32,
  `fill-2`), link nhỏ `fg-subtle` dưới, đến 10 phút sau giờ bắt đầu; địa điểm; khách — số người, đồng ý / từ
  chối / chưa trả lời, từng người: chữ cái đầu trong vòng 28, dấu ✓ kem hay ? `fill-4` (không xanh: bảng màu),
  địa chỉ, "Organizer"; mô tả của chính sự kiện (tối đa 6 dòng; khối Google tự thêm và dòng chỉ chứa link họp
  bị bỏ); nhắc; tên lịch. **Chốt**
- **Dữ liệu**: đọc từ EDS khi bấm, chỉ sự kiện đó (như Join); phần đầu hiện ngay. Google chỉ gửi địa chỉ email
  của khách qua CalDAV, không có tên hay ảnh. Lỗi: chỉ phần đầu. Chỉ xem: không sửa, xoá hay trả lời lời mời (ghi
  vào lịch là mục M5). **Chốt**
- **Chấm màu**: chấm ở mỗi hàng của danh sách mang màu của lịch (`Color` của nguồn trong EDS), thay màu xám.
  **Chốt**

## Tab Clipboard

![Tab Clipboard: một link được chọn, một màu, tìm kiếm, tạm dừng và Xoá hỏi lại, pill khi đổi mục, lúc chưa có gì](images/clipboard.png)

*Ethan, 2026-12-02 (mục M5 "Clipboard tab"): thay được các tính năng của Clipboard Indicator, cộng bốn cái
lấy từ các trình quản lý clipboard khác (dán chữ trơn, nút theo loại, gửi sang điện thoại, giữ khi app
đóng — cái cuối GNOME đã tự làm).*

- **Bố cục**: hai cột như tab Lịch, cột trái 45 %. Trái: ô tìm (`fill-1`, bo 16) với Tạm dừng và Xoá
  (tròn 32), rồi "Đã ghim" và "Gần đây"; mỗi hàng một ô 24 (icon loại trên `fill-2`, ô màu của chính
  màu đó, ảnh thu nhỏ), một dòng chữ, app · bao lâu (`fg-muted`), số 1–9 bên phải (`fg-subtle`) cho
  Ctrl+1…9. Hàng đang chọn `fill-2`. Phải: xem trước (`fill-1`, bo 16), một dòng thông tin, rồi Dán
  (nút chính `fill-inverse`) và các nút tròn 30: Chép, Ghim/Bỏ ghim, Sửa, theo loại Mở (link) hay
  Hiện trong Files (tệp), Gửi sang điện thoại (khi GSConnect có máy), Xoá. **Chốt**
- **Loại**: chữ (kèm html nếu app có), link, màu (#rgb, rgb(), hsl(): ba nút chép hex / rgb / hsl,
  xếp dọc), ảnh (xem lớn, bấm để mở cỡ thật), tệp (tên từng tệp). **Chốt**
- **Bấm**: lần đầu chọn, bấm lại hàng đang chọn là dán. Dán: đặt clipboard, đóng island, bấm
  Shift+Insert (Ctrl+Shift+Insert trong terminal) như Clipboard Indicator. Shift+Enter dán bản html:
  GNOME chỉ giữ một kiểu mỗi lần Buoy đặt clipboard, nên Enter dán chữ trơn. **Chốt**
- **Phím**: ↑↓ chọn · Enter dán · Ctrl+1…9 · Ctrl+C chép không dán · Ctrl+P ghim · Ctrl+E sửa ·
  Delete xoá · gõ là tìm (không phân biệt hoa thường và dấu, chữ khớp in đậm) · Esc lùi một bước
  (sửa, câu hỏi, ô tìm) rồi đóng. Ctrl+F9 mở tab, Ctrl+F11/F12 đổi qua lại các mục (pill 1,5 s như
  "Đã chép", "3 / 24"), Ctrl+F8 tạm dừng; đổi được trong prefs. **Chốt**
- **Xoá hết** hỏi lại ở cột phải, mục ghim giữ nguyên; nút Xoá màu kem như nút chính (bảng màu không
  có đỏ cho nút). **Sửa** cũng ở cột phải: chữ, và tên cho mục đã ghim. **Chốt**
- **Không lưu**: bí mật của trình quản lý mật khẩu, app loại trừ, lúc tạm dừng (hàng mờ). Trong bộ
  nhớ; mục ghim lưu trong `~/.cache/buoy/clipboard` (prefs: không, mục ghim, tất cả). Nhập lịch sử
  của Clipboard Indicator một lần từ prefs. **Chốt**
