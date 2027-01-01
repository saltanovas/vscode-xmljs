'use strict';

/**
 * Scripts calling each other by name (`Samples.Shop.SonarQubeCheck(basketId)`): every
 * script's header is turned into a TypeScript declaration, which VS Code's JavaScript
 * support reads for completion, parameter hints and hover. Pure: no VS Code dependency.
 *
 *   <script name="Samples.Shop.SonarQubeCheck">        declare namespace Samples.Shop {
 *     <label>SonarQubeCheck</label>                       /** SonarQubeCheck ... *\/
 *     <parameterList>                            ->       function SonarQubeCheck(basketId: string): any;
 *       <parameter name="basketId" type="in">           }
 *         <mandatory>true</mandatory>
 *         <type>string</type>
 */

const { cdataTags } = require('./cdata');

/**
 * @typedef {object} ScriptParameter
 * @property {string} name
 * @property {string} direction   `in`, `out`, ... as in the header ('' if not given)
 * @property {boolean} mandatory
 * @property {string} type        the header's type ('' if not given)
 *
 * @typedef {object} ScriptHeader
 * @property {string} name        e.g. `Samples.Shop.SonarQubeCheck`
 * @property {string} label
 * @property {ScriptParameter[]} parameters
 */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(text) {
    return text
        .replace(/&(amp|lt|gt|quot|apos);/g, (m, e) => ENTITIES[e])
        .replace(/&#(x[0-9a-f]+|\d+);/gi, (m, n) =>
            String.fromCodePoint(n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n)),
        )
        .trim();
}

function attribute(attrs, name) {
    const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attrs);
    return m ? decode(m[2] !== undefined ? m[2] : m[3]) : '';
}

function childText(xml, tag) {
    const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}\\s*>`).exec(xml);
    return m ? decode(m[1]) : '';
}

/**
 * The header of a script file: its root element (one of the tags, with a `name`), label and
 * parameters. Only the part before the first CDATA is read. Null for any other XML.
 * @param {string} xml
 * @param {string[]} [tags]
 * @returns {ScriptHeader | null}
 */
function parseScriptHeader(xml, tags) {
    const cdata = xml.indexOf('<![CDATA[');
    const head = cdata < 0 ? xml : xml.slice(0, cdata);
    const body = head.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/g, '');
    const root = /<([\w.:-]+)(\s[^>]*)?>/.exec(body);
    if (!root || !cdataTags(tags).includes(root[1])) return null;
    const name = attribute(root[2] || '', 'name');
    if (!name) return null;

    const list = /<parameterList\b[^>]*>([\s\S]*?)<\/parameterList\s*>/.exec(head);
    const parameters = [];
    const re = /<parameter\b([^>]*?)(\/>|>([\s\S]*?)<\/parameter\s*>)/g;
    let m;
    while (list && (m = re.exec(list[1])) !== null) {
        const inner = m[3] || '';
        parameters.push({
            name: attribute(m[1], 'name'),
            direction: attribute(m[1], 'type'),
            mandatory: childText(inner, 'mandatory').toLowerCase() === 'true',
            type: childText(inner, 'type'),
        });
    }
    // The script's own label, not one inside its parameters.
    const ownPart = head.slice(root.index).replace(/<parameterList\b[\s\S]*?<\/parameterList\s*>/, '');
    return { name, label: childText(ownPart, 'label'), parameters };
}

const RESERVED = new Set(
    (
        'break case catch class const continue debugger default delete do else enum export extends false finally for function ' +
        'if import in instanceof new null return super switch this throw true try typeof var void while with ' +
        'implements interface let package private protected public static yield'
    ).split(' '),
);
const isIdentifier = (s) => /^[A-Za-z_$][\w$]*$/.test(s) && !RESERVED.has(s);

/** TypeScript type for a header type; anything unknown is `any`. */
function tsType(type) {
    const t = type.toLowerCase();
    if (t === 'string' || t === 'text') return 'string';
    if (/^(int|integer|long|short|byte|float|double|decimal|number|numeric)$/.test(t)) return 'number';
    if (t === 'boolean' || t === 'bool') return 'boolean';
    if (t === 'date' || t === 'datetime') return 'Date';
    return 'any';
}

function comment(lines, indent) {
    const safe = lines.filter(Boolean).map((l) => l.replace(/\*\//g, '* /'));
    return safe.length ? `${indent}/**\n${safe.map((l) => `${indent} * ${l}`).join('\n')}\n${indent} */\n` : '';
}

/** One script as a declaration, or '' when its name can't be called as `A.B.c(...)`. */
function declarationOf(header, file) {
    const parts = header.name.split('.');
    if (!parts.every(isIdentifier)) return '';
    const fn = parts.pop();
    const params = header.parameters.map((p, i) => ({
        ...p,
        id: isIdentifier(p.name) ? p.name : `${p.name.replace(/\W/g, '_') || 'p'}_${i}`,
    }));
    // Only trailing non-mandatory parameters can be optional in a signature.
    let firstOptional = params.length;
    while (firstOptional > 0 && !params[firstOptional - 1].mandatory) firstOptional--;
    const signature = params.map((p, i) => `${p.id}${i >= firstOptional ? '?' : ''}: ${tsType(p.type)}`).join(', ');
    const indent = parts.length ? '  ' : '';
    const docs = comment(
        [
            header.label && header.label !== fn ? header.label : '',
            file ? `Defined in ${file}` : '',
            ...params.map(
                (p) =>
                    `@param ${p.id} ${[p.direction, p.mandatory ? 'mandatory' : 'optional', p.type].filter(Boolean).join(', ')}`,
            ),
        ],
        indent,
    );
    const declaration = `${docs}${indent}${parts.length ? '' : 'declare '}function ${fn}(${signature}): any;\n`;
    return parts.length ? `declare namespace ${parts.join('.')} {\n${declaration}}\n` : declaration;
}

/**
 * The declarations file for a set of scripts, sorted by name so it only changes when they do.
 * @param {{header: ScriptHeader, file: string}[]} scripts  `file`: shown in the docs
 */
function buildDeclarations(scripts) {
    const sorted = [...scripts].sort(
        (a, b) => a.header.name.localeCompare(b.header.name) || a.file.localeCompare(b.file),
    );
    return (
        '// Generated by XMLJS Language Support from the headers of your scripts: do not edit.\n' +
        '// Lets scripts call each other by name, with completion and parameter hints.\n\n' +
        sorted
            .map((s) => declarationOf(s.header, s.file))
            .filter(Boolean)
            .join('\n')
    );
}

/** The jsconfig.json that makes the generated folder one JavaScript project. */
function buildJsConfig() {
    return (
        JSON.stringify(
            {
                compilerOptions: { allowJs: true, checkJs: false, noEmit: true },
                include: ['**/*.js', '**/*.d.ts'],
            },
            null,
            2,
        ) + '\n'
    );
}

module.exports = { parseScriptHeader, buildDeclarations, buildJsConfig };
