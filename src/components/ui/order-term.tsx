/** "ออเดอร์" on screen; printed customer documents keep "คำสั่งซื้อ". */
export default function OrderTerm() {
  return (
    <>
      <span className="print:hidden">ออเดอร์</span>
      <span className="hidden print:inline">คำสั่งซื้อ</span>
    </>
  );
}
