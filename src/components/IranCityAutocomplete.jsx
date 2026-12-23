import { useMemo, useState } from "react";
import IRAN_CITIES from "../data/iran-cities-official-1404.json";
import { cityText, regionOf, requiresCityChoice, selectedCity } from "../../shared/match-v2/city-me07.mjs";
import "./IranCityAutocomplete.css";

const cities = IRAN_CITIES.map(row => ({
  ...row, name: cityText(row.name), search: cityText(row.name).replaceAll(" ", "")
})).sort((a,b) => a.name.localeCompare(b.name,"fa") || a.id-b.id);
const CITY_NAMES = cities.map(row=>row.name);

export default function IranCityAutocomplete({ value = "", cityId, onChange, onSelect, disabled = false, error = false, appearance = "add" }) {
  const [open, setOpen] = useState(false);
  const query = cityText(value);
  const chosen = selectedCity(value,cityId);
  const ambiguous = requiresCityChoice(value);
  const prefix = appearance === "edit" ? "edit-parking" : "add-parking";
  const matches = useMemo(() => {
    if (!query) return cities.slice(0,80);
    const key = query.replaceAll(" ", "");
    const exact=[], starts=[], contains=[];
    for (const row of cities) {
      if (row.search === key) exact.push(row);
      else if (row.search.startsWith(key)) starts.push(row);
      else if (row.search.includes(key)) contains.push(row);
    }
    return [...exact,...starts,...contains].slice(0,80);
  }, [query]);

  const setValue = (name, id=null) => onChange?.({target:{name:"city",value:name,cityId:id}});
  function choose(row) {
    const name = row.name;
    setValue(name,row.id);
    setOpen(false);
    onSelect?.(name);
  }

  return (
    <div className="iran-city-autocomplete" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event=>{if(event.key==="Escape")setOpen(false);}}>
      <div className={[prefix+"-input",error ? prefix+"-input--error" : ""].filter(Boolean).join(" ")}>
        <span className={prefix+"-input__icon"}>⌖</span>
        <input id="city" name="city" type="text" autoComplete="off"
          placeholder="نام شهر را بنویس یا انتخاب کن" value={value} disabled={disabled}
          aria-describedby={ambiguous ? "city-region" : undefined}
          onFocus={()=>setOpen(true)} onClick={()=>setOpen(true)}
          onChange={event=>{setValue(event.target.value); setOpen(true);}}
          onKeyDown={event=>{
            if(event.key!=="Enter")return;
            if(ambiguous || CITY_NAMES.includes(query) || chosen){
              event.preventDefault();
              if(chosen)choose(chosen);
              else setOpen(true);
            }
          }}
        />
      </div>
      {ambiguous && <small id="city-region" role="status">{chosen ? "استان "+regionOf(chosen) : "برای تشخیص شهر، گزینهٔ درست را از فهرست انتخاب کنید."}</small>}
      {open && !disabled && (
        <div className="iran-city-autocomplete__menu" role="group" aria-label="شهر و استان">
          {matches.length ? matches.map(row => (
            <button type="button" key={row.id} className="iran-city-autocomplete__option"
              onMouseDown={event=>event.preventDefault()} onClick={()=>choose(row)}>
              {row.name} — {regionOf(row)}
            </button>
          )) : <div className="iran-city-autocomplete__empty">شهری با این نام پیدا نشد.</div>}
        </div>
      )}
    </div>
  );
}
