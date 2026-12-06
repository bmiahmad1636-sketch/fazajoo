import { useId } from "react";
import "./ListingContactPrivacy.css";

export default function ListingContactPrivacy({ visible, onChange, disabled }) {
  const group = useId();
  return (
    <fieldset className="fj-contact-privacy" disabled={disabled}>
      <legend>روش ارتباط با شما</legend>
      <label className={visible !== true ? "is-selected" : ""}>
        <input type="radio" name={group} checked={visible !== true} onChange={() => onChange(false)} />
        <span><strong>فقط گفتگو در فضاجو</strong><small>شماره تماس شما به بازدیدکنندگان نمایش داده نمی‌شود.</small></span>
      </label>
      <label className={visible === true ? "is-selected" : ""}>
        <input type="radio" name={group} checked={visible === true} onChange={() => onChange(true)} />
        <span><strong>تماس تلفنی و گفتگو</strong><small>کاربران واردشده می‌توانند شماره ثبت‌شده برای این آگهی را ببینند.</small></span>
      </label>
      <p>این انتخاب مستقل از اجازه همکاری با مشاوران است. شماره را در متن عمومی آگهی یا تصاویر وارد نکنید.</p>
    </fieldset>
  );
}
