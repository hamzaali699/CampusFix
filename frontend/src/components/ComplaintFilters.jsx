import { Search } from 'lucide-react';
import { secondaryButton } from './AccountControls.jsx';

const statuses = ['Pending', 'Assigned', 'In Progress', 'Resolved'];

function uniqueNames(names) {
  const values = new Map();
  for (const name of names) {
    if (name && !values.has(name.toLowerCase())) values.set(name.toLowerCase(), name);
  }
  return [...values.values()].sort((first, second) => first.localeCompare(second));
}

function roomsFor(locations, building) {
  return uniqueNames(locations.filter((location) =>
    !building || location.building.toLowerCase() === building.toLowerCase()).map((location) => location.room));
}

function SelectFilter({ label, children, ...props }) {
  return <label className="grid min-w-0 gap-2 text-sm font-semibold text-navy">
    {label}<select className="control" {...props}>{children}</select>
  </label>;
}

export default function ComplaintFilters({ search, onSearch, values, onChange, metadata, role, onClear }) {
  const buildings = uniqueNames(metadata.locations.map((location) => location.building));
  const rooms = roomsFor(metadata.locations, values.building);

  function changeBuilding(event) {
    const building = event.target.value;
    const room = roomsFor(metadata.locations, building).some((name) => name.toLowerCase() === values.room.toLowerCase())
      ? values.room : '';
    onChange({ building, room });
  }

  return <section className="surface space-y-4" aria-label="Search and filter complaints">
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid min-w-0 grow basis-56 gap-2 text-sm font-semibold text-navy">
        Search complaints
        <span className="relative">
          <Search size={19} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-royal" />
          <input type="search" className="control pl-10" value={search} maxLength={120}
            placeholder="Start of a word, ID or code" onChange={(event) => onSearch(event.target.value)} />
        </span>
      </label>
      <button type="button" className={secondaryButton} onClick={onClear}>Clear Filters</button>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <SelectFilter label="Category" value={values.category} onChange={(event) => onChange({ category: event.target.value })}>
        <option value="">All Categories</option>
        {metadata.categories.map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
      </SelectFilter>
      <SelectFilter label="Status" value={values.status} onChange={(event) => onChange({ status: event.target.value })}>
        <option value="">All Statuses</option>
        {statuses.filter((status) => role !== 'staff' || status !== 'Pending').map((status) => <option key={status}>{status}</option>)}
      </SelectFilter>
      <SelectFilter label="Building" value={values.building} onChange={changeBuilding}>
        <option value="">All Buildings</option>
        {buildings.map((building) => <option key={building}>{building}</option>)}
      </SelectFilter>
      <SelectFilter label="Room or Area" value={values.room} onChange={(event) => onChange({ room: event.target.value })}>
        <option value="">All Rooms or Areas</option>
        {rooms.map((room) => <option key={room}>{room}</option>)}
      </SelectFilter>
    </div>
  </section>;
}
