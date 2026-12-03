import { draggable, dropTargetForElements, monitorForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { disableNativeDragPreview } from "@atlaskit/pragmatic-drag-and-drop/element/disable-native-drag-preview";
import { preventUnhandled } from "@atlaskit/pragmatic-drag-and-drop/prevent-unhandled";

export const dnd = { draggable, dropTargetForElements, monitorForElements, combine, disableNativeDragPreview, preventUnhandled };

export type Dnd = typeof dnd;

Object.assign(window, { __pinedanDnd: dnd });
