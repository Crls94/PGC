import { useState } from 'react';

export type Opcion = { value: string; label: string };

// Lista de casillas: un clic marca y otro clic desmarca. Sustituye a <select multiple>,
// que exige Ctrl+clic para quitar una opción y no permitía revertir la selección.
// Los valores marcados se envían con el formulario bajo `name`, como antes.
export function CheckList({ legend, name, options, disabled = false }: {
  legend: string; name: string; options: Opcion[]; disabled?: boolean;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  // Si una opción desaparece (p. ej. al recargar), deja de contar como marcada.
  const marcadas = selected.filter(value => options.some(o => o.value === value));
  const toggle = (value: string) =>
    setSelected(s => s.includes(value) ? s.filter(v => v !== value) : [...s, value]);
  return <fieldset className="check-list-group" disabled={disabled}>
    <legend>{legend}</legend>
    <div className="check-list">
      {options.map(o => <label key={o.value} className="check-option">
        <input type="checkbox" name={name} value={o.value} checked={marcadas.includes(o.value)} onChange={() => toggle(o.value)} />
        {o.label}
      </label>)}
    </div>
    {marcadas.length > 0 && <button type="button" className="secondary check-list-clear" onClick={() => setSelected([])}>
      Quitar selección ({marcadas.length})
    </button>}
  </fieldset>;
}
