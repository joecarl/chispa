import { component, computed, signal, componentList, Signal, isWritableSignal } from 'chispa';
import tpl from './demo-table-component.html';

interface IDemoItem {
	id: number;
	nombre: string;
	edad: number;
	ciudad: string;
}

const MyList = componentList<IDemoItem, { citySuffix: Signal<string> }>(
	(item, index, list, props) => {
		if (!isWritableSignal(list)) {
			throw new Error('List must be a writable signal');
		}
		const showDetail = signal(false);

		const row = tpl.listRow({
			nodes: {
				id: { inner: () => item.get().id },
				name: { inner: () => item.get().nombre },
				age: { inner: () => item.get().edad },
				city: { inner: () => item.get().ciudad + props.citySuffix.get() },
				editBtn: {
					onclick: () => {
						list.update((v) => {
							const idx = index.get();
							const newList = [...v];
							newList[idx] = { ...newList[idx], nombre: newList[idx].nombre + ' (editado)' };
							return newList;
						});
					},
				},
				moveupBtn: {
					onclick: () => {
						const idx = index.get();
						if (idx > 0) {
							list.update((v) => {
								const newList = [...v];
								[newList[idx - 1], newList[idx]] = [newList[idx], newList[idx - 1]];
								return newList;
							});
						}
					},
				},
				removeBtn: {
					onclick: () => {
						const idx = index.get();
						list.update((v) => v.filter((_, i) => i !== idx));
					},
				},
				detailBtn: {
					onclick: () => showDetail.update((v) => !v),
				},
			},
		});

		// Un item puede tener varios nodos: la fila de detalle va bajo la suya, se mueve y se elimina con ella
		const detail = () =>
			showDetail.get()
				? tpl.detailRow({ nodes: { detailText: { inner: () => `${item.get().nombre}, ${item.get().edad} años, ${item.get().ciudad}` } } })
				: null;

		return [row, detail];
	},
	(item) => item.id
);

const SpecialItem = component(() => {
	return tpl.specialItem({});
});

export const DemoTable = component((props) => {
	const showTable = signal(true);
	const showSpecialList = signal(true);
	const citySuffix = signal(' 🌆');

	const list = signal<IDemoItem[]>([
		{ id: 1, nombre: 'Juan 🐟', edad: 25, ciudad: 'Madrid' },
		{ id: 2, nombre: 'Ana 🎶', edad: 30, ciudad: 'Barcelona' },
		{ id: 3, nombre: 'Luis 💻', edad: 28, ciudad: 'Valencia' },
	]);
	let idCounter = 4;

	const hiddenRowsIndicator = tpl.listRow({
		nodes: {
			id: { inner: '-' },
			name: { inner: '*** Filas desmontadas ***', style: { fontStyle: 'italic', color: 'rgb(143 106 48)' } },
			age: { inner: '-' },
			city: { inner: '-' },
			// Esta fila no lleva botones: declararlos como null los omite a propósito
			// (si simplemente faltasen, chispa avisaría en consola de que no tienen binding)
			editBtn: null,
			moveupBtn: null,
			removeBtn: null,
			detailBtn: null,
		},
	});

	return tpl.fragment({
		listRow: () => (showTable.get() ? MyList(list, { citySuffix }) : hiddenRowsIndicator),
		// La fila de detalle la crea cada item de la lista
		detailRow: null,
		addBtn: {
			onclick: () => {
				if (showTable.get() === false) {
					alert('Primero debes mostrar la tabla para añadir filas.');
					return;
				}
				list.update((v) => [...v, { id: idCounter++, nombre: 'Nuevo', edad: 0, ciudad: 'Ciudad' }]);
				citySuffix.set(' 🌃');
			},
		},
		toggleBtn: {
			onclick: () => {
				showTable.update((v) => !v);
			},
		},
		toggleSpecialListBtn: {
			onclick: () => {
				showSpecialList.update((v) => !v);
			},
		},
		specialList: { inner: () => (showSpecialList.get() ? ['TEST', SpecialItem()] : '-') },
	});
});
