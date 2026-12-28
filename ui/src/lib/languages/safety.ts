import { mayNotShorten, type StringKey } from "../strings";
export const isSafety = (key: StringKey): boolean => mayNotShorten(key);
