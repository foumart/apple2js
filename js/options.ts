import Prefs from './prefs';

export const BOOLEAN_OPTION = 'BOOLEAN_OPTION';
export const SELECT_OPTION = 'SELECT_OPTION';
export const SLIDER_OPTION = 'SLIDER_OPTION';
export const RADIO_OPTION = 'RADIO_OPTION';
export const LABEL_OPTION = 'LABEL_OPTION';
export const ACTION_OPTION = 'ACTION_OPTION';
export const TEXT_OPTION = 'TEXT_OPTION';

export interface Option {
    name: string;
    label: string;
    type: string;
    defaultVal: string | boolean | number;
}

export interface BooleanOption extends Option {
    type: typeof BOOLEAN_OPTION;
    defaultVal: boolean;
}

export interface SelectOption extends Option {
    type: typeof SELECT_OPTION;
    defaultVal: string;
    values: Array<{ name: string; value: string }>;
}

export interface RadioOption extends Option {
    type: typeof RADIO_OPTION;
    defaultVal: string;
    values: Array<{ name: string; value: string; hint?: string }>;
}

export interface SliderOption extends Option {
    type: typeof SLIDER_OPTION;
    defaultVal: number;
    min: number;
    max: number;
    step: number;
}

export interface LabelOption extends Option {
    type: typeof LABEL_OPTION;
    defaultVal: '';
}

export interface ActionOption extends Option {
    type: typeof ACTION_OPTION;
    defaultVal: '';
}

export interface TextOption extends Option {
    type: typeof TEXT_OPTION;
    defaultVal: string;
}

export interface OptionSection {
    name: string;
    options: Option[];
}

export interface OptionHandler {
    getOptions: () => OptionSection[];
    setOption: (name: string, value: string | boolean | number) => void;
}

// Debug overlay starts off on every load and is not restored from storage.
const EPHEMERAL_OPTIONS = new Set(['debug_grid']);

export class Options {
    private prefs: Prefs = new Prefs();
    private options: Record<string, Option> = {};
    private handlers: Record<string, OptionHandler> = {};
    private sections: OptionSection[] = [];
    private sessionValues: Record<string, boolean> = {};

    addOptions(handler: OptionHandler) {
        const sections = handler.getOptions();
        for (const section of sections) {
            const { options } = section;
            for (const option of options) {
                const { name, type } = option;
                if (type === LABEL_OPTION) {
                    continue;
                }
                this.handlers[name] = handler;
                this.options[name] = option;
                if (type === ACTION_OPTION) {
                    continue;
                }
                if (EPHEMERAL_OPTIONS.has(name) && type === BOOLEAN_OPTION) {
                    this.sessionValues[name] = false;
                    handler.setOption(name, false);
                    continue;
                }
                const value = this.getOption(name);
                if (value == null) {
                    continue;
                }
                if (
                    type === SELECT_OPTION ||
                    type === RADIO_OPTION ||
                    type === TEXT_OPTION
                ) {
                    handler.setOption(name, String(value));
                    continue;
                }
                handler.setOption(name, isNaN(Number(value)) ? 1 : value);
            }
            this.sections.push(section);
        }
    }

    getOption(name: string): string | boolean | number | undefined {
        const option = this.options[name];
        if (option) {
            const { name, defaultVal, type } = option;
            if (EPHEMERAL_OPTIONS.has(name) && type === BOOLEAN_OPTION) {
                return this.sessionValues[name] ?? false;
            }
            const stringVal = String(defaultVal);
            const prefVal = this.prefs.readPref(name, stringVal);
            switch (type) {
                case BOOLEAN_OPTION:
                    return prefVal === 'true';
                case SLIDER_OPTION:
                    return Number(prefVal);
                default:
                    return prefVal;
            }
        }
    }

    setOption(name: string, value: string | boolean | number) {
        if (name in this.options) {
            const handler = this.handlers[name];
            const option = this.options[name];
            if (option.type === ACTION_OPTION) {
                handler.setOption(name, value);
                return;
            }
            if (
                EPHEMERAL_OPTIONS.has(name) &&
                option.type === BOOLEAN_OPTION
            ) {
                const on = Boolean(value);
                this.sessionValues[name] = on;
                handler.setOption(name, on);
                return;
            }
            this.prefs.writePref(name, String(value));
            switch (option.type) {
                case BOOLEAN_OPTION:
                    handler.setOption(name, Boolean(value));
                    break;
                case SLIDER_OPTION:
                    handler.setOption(name, Number(value));
                    break;
                default:
                    handler.setOption(name, String(value));
            }
        }
    }

    getOptions() {
        return this.options;
    }

    getSections() {
        return this.sections;
    }
}
