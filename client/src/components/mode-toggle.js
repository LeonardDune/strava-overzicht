"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ModeToggle = ModeToggle;
var lucide_react_1 = require("lucide-react");
var button_1 = require("@/components/ui/button");
var theme_provider_1 = require("@/components/theme-provider");
function ModeToggle() {
    var _a = (0, theme_provider_1.useTheme)(), setTheme = _a.setTheme, theme = _a.theme;
    return (<button_1.Button variant="outline" size="icon" onClick={function () { return setTheme(theme === "light" ? "dark" : "light"); }}>
      <lucide_react_1.Sun className="h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0"/>
      <lucide_react_1.Moon className="absolute h-[1.2rem] w-[1.2rem] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100"/>
      <span className="sr-only">Toggle theme</span>
    </button_1.Button>);
}
