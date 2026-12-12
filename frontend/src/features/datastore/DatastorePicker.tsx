import { type Datastore, datastoreApi } from "@/api/datastore";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

export function DatastorePicker({
	value,
	onChange,
	className,
}: {
	value: string;
	onChange: (id: string) => void;
	className: string;
}) {
	const [stores, setStores] = useState<Datastore[] | null>(null);
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		const controller = new AbortController();
		datastoreApi.list(controller.signal).then(
			(items) => {
				if (!controller.signal.aborted) setStores(items);
			},
			() => {
				if (!controller.signal.aborted) setFailed(true);
			},
		);
		return () => controller.abort();
	}, []);

	const missing = value && !stores?.some((store) => store.id === value);
	return (
		<div className="space-y-1.5">
			<select
				aria-label="Datastore"
				className={className}
				value={value}
				disabled={stores === null}
				onChange={(event) => onChange(event.target.value)}
			>
				<option value="" disabled>
					{failed
						? "Could not load datastores"
						: stores
							? "Select a datastore"
							: "Loading datastores…"}
				</option>
				{missing && (
					<option value={value} disabled>
						{stores ? "Datastore unavailable" : "Selected datastore"}
					</option>
				)}
				{stores?.map((store) => (
					<option key={store.id} value={store.id}>
						{store.name}
					</option>
				))}
			</select>
			{stores?.length === 0 && (
				<Link className="text-xs text-ui-muted underline" to="/datastore">
					Create a datastore
				</Link>
			)}
		</div>
	);
}
