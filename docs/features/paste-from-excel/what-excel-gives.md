# What Excel, Chrome and PowerPoint really do

**Measured on 2026-12-24** with desktop Excel and PowerPoint (16.0.20625) and Google Chrome on Windows, with invented numbers. Also with a decimal comma (57,9) set in Excel. Not measured: Mac, Safari, Firefox, Excel in the browser, Google Sheets, Excel in another language.

## What a web page gets from copied cells

Four things: plain text (tabs between cells), HTML, rich text (RTF), and a picture of the cells. All hold **only the number as Excel shows it**. The full number is not in the text, the HTML or the rich text (looked for and not found). It is on the clipboard in a format of its own (`XML Spreadsheet`), but Chrome does not pass that one to a web page.

| Cell in Excel | Plain text | HTML |
|---|---|---|
| 57.8634, shown with one decimal | `57.9` | `57.9`, and the format code `0.0` |
| −3.04 in brackets | `(3.0)` | the same |
| 12.34% , `$1,234,568`, `$18.4M`, `7.5x`, `Dec-26` | as shown | as shown |
| Accounting format | ` $(1,250.5)`, zero is ` $-   ` | the same, padded with many spaces |
| Column too narrow, Excel shows `###` | **the right number** | **`###`**, centered |
| 123456789012 with no format | `1.23457E+11` | not looked at |
| −12.5 with the format "red, no minus sign" | **`12.5`** | `12.5` in red, format code `0.0;[Red]0.0` |
| −7.5 with a format that drops the minus sign, such as `0.0;0.0`, `General;[Red]General` or `0.0" US-$";0.0" US-$"` | **`7.5`** | `7.5`, and the format code |
| Negative in the color of its format, such as `[Red]` or `[Color10]` | as shown | always `<font color="#…">` around it, also if the cell has that color anyway |
| Format with a condition: `[>=1000]#,##0,"K";0` | Excel writes the minus sign itself. Not so for a condition at zero: `[<0]0.0;0.0` | not looked at |
| One column, or one cell | **no tab at all**, only line ends | a table |
| Error | `#DIV/0!` | `#DIV/0!` |
| Number hidden by format `;;;` | empty | empty |
| Only empty cells | line ends, **without tabs** | a table. With it comes a white picture |
| Two lines in one cell | in quotes: `"FY24⏎actual"` | with a line break |
| Text that starts with a quote, such as `"Adjusted" EBITDA` | as it is, so it looks like the case above | as it is |
| Small footnote mark: EBITDA¹ | **`EBITDA1`** | `EBITDA<sup>1</sup>` |
| Merged title over 4 columns | the title, then 3 empty cells | one cell, `colspan=4` |
| Long text that runs over an empty cell | the text, then an empty cell | one cell, `colspan=2`, marked `mso-ignore:colspan`. **It is not merged.** A simple reader would move the numbers after it one column to the left |
| Selection larger than the data | **ends at the last used cell**, to the right and down | goes on with empty cells |
| Picture or chart inside the selection | not there | an `<img>`; the cell under its corner sits in a table of its own, with its format there |
| Picture or chart that sticks out of the selection | not there | not there |
| Struck-out number | as a normal number | `<s>57.9</s>` |
| Title merged over two full rows | the title, then empty cells | the second row is `<tr></tr>` |
| Hidden row or column, row taken out by a filter | not there | not there |
| 0.44 + 0.44 = 0.88, one decimal | `0.4`, `0.4`, `0.9` | the same |
| Color, shading, bold, borders, indent, alignment | not there | there |

So neither of the two can be trusted alone. The text has the right numbers. The HTML has the merged cells, the footnote marks and the warnings about minus signs. Where they do not have the same cells, something was read wrongly.

The real output for these cases is in `shelfware/tests/browser/fixtures/excel-samples.json`, as Chrome gave it to a page.

## What PowerPoint does

- Cells pasted with one cell selected: they go in from that cell to the right and down.
- The block runs over the edge of the table: PowerPoint **adds rows and columns** (3 × 3 into the last cell of a 4 × 4 table gives 6 × 6).
- Cells pasted with nothing selected: a new table with the numbers as shown (`11.7` for 11.678).
- A new table can have 75 rows and 75 columns. PowerPoint refuses 76.
- Not measured: a block of cells selected before pasting.

## What Shelfware did before this feature

- Cells from Excel on the slide: refused, with a message. Not so for one column: it has no tab, so by the code it lands as loose text (read in the code, not tried).
- Several cells pasted while typing in a text box: they land as loose text (read in the code, not tried).
- Cells from Excel on selected table cells: refused, with the same message.
- Ctrl+C or Ctrl+X on selected table cells: takes nothing, and says so.
