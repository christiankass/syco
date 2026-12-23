<?php

namespace App\Services;

use Carbon\CarbonInterface;
use RuntimeException;
use XMLWriter;
use ZipArchive;

/**
 * Écrit un classeur Excel. Un texte reste un texte : une cellule qui commence par « = » n'est jamais une formule.
 * Écrit ici, car la bibliothèque courante demande une version plus récente de PHP pour être sans faille connue.
 */
class Spreadsheet
{
    private const MAX_CELL = 32767;

    private const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

    private const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

    /** @param list<array{title: string, columns: list<string>, rows: iterable<list<string|int|float|CarbonInterface|null>>}> $sheets */
    public static function write(string $path, array $sheets): void
    {
        $zip = new ZipArchive;
        if ($zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('Classeur impossible à créer');
        }
        $parts = [];
        $names = [];
        foreach ($sheets as $i => $sheet) {
            $parts[] = $part = (string) tempnam(sys_get_temp_dir(), 'syco');
            self::sheet($part, $sheet['columns'], $sheet['rows']);
            $zip->addFile($part, 'xl/worksheets/sheet'.($i + 1).'.xml');
            $names[] = self::name($sheet['title'], $names);
        }
        $each = fn (callable $line) => implode('', array_map($line, array_keys($names), $names));
        $xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
        $office = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
        $zip->addFromString('[Content_Types].xml', $xml.'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            ."<Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"$office.sheet.main+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"$office.styles+xml\"/>"
            .$each(fn (int $i) => '<Override PartName="/xl/worksheets/sheet'.($i + 1).".xml\" ContentType=\"$office.worksheet+xml\"/>").'</Types>');
        $zip->addFromString('_rels/.rels', $xml.'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'.self::REL.'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
        $zip->addFromString('xl/_rels/workbook.xml.rels', $xml.'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="'.self::REL.'/styles" Target="styles.xml"/>'
            .$each(fn (int $i) => '<Relationship Id="rId'.($i + 1).'" Type="'.self::REL.'/worksheet" Target="worksheets/sheet'.($i + 1).'.xml"/>').'</Relationships>');
        $zip->addFromString('xl/workbook.xml', $xml.'<workbook xmlns="'.self::NS.'" xmlns:r="'.self::REL.'"><sheets>'
            .$each(fn (int $i, string $name) => '<sheet name="'.htmlspecialchars($name, ENT_QUOTES | ENT_XML1).'" sheetId="'.($i + 1).'" r:id="rId'.($i + 1).'"/>').'</sheets></workbook>');
        // Style 0 : texte sur plusieurs lignes. 1 : en-tête. 2 : jour. 3 : jour et heure.
        $zip->addFromString('xl/styles.xml', $xml.'<styleSheet xmlns="'.self::NS.'"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
            .'<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF4FF"/></patternFill></fill></fills>'
            .'<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
            .'<xf numFmtId="164" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf><xf numFmtId="165" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
        $closed = $zip->close();
        array_map(unlink(...), $parts);
        $closed || throw new RuntimeException('Classeur impossible à écrire');
    }

    /**
     * @param  list<string>  $columns
     * @param  iterable<list<string|int|float|CarbonInterface|null>>  $rows
     */
    private static function sheet(string $path, array $columns, iterable $rows): void
    {
        $xml = new XMLWriter;
        $xml->openUri($path);
        $xml->startDocument('1.0', 'UTF-8', 'yes');
        $xml->startElement('worksheet');
        $xml->writeAttribute('xmlns', self::NS);
        // La ligne d'en-tête reste visible
        $xml->writeRaw('<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="'.count($columns).'" width="24" customWidth="1"/></cols><sheetData>');
        self::row($xml, $columns, 1);
        foreach ($rows as $n => $row) {
            self::row($xml, $row, 0);
            if ($n % 500 === 0) {
                $xml->flush();
            }
        }
        $xml->writeRaw('</sheetData>');
        $xml->endElement();
        $xml->flush();
    }

    /** @param list<string|int|float|CarbonInterface|null> $cells */
    private static function row(XMLWriter $xml, array $cells, int $style): void
    {
        $xml->startElement('row');
        foreach ($cells as $cell) {
            $xml->startElement('c');
            if ($cell instanceof CarbonInterface) {
                // Excel compte les jours depuis le 30 décembre 1899, sans fuseau
                $seconds = $cell->getTimestamp() + $cell->getOffset();
                $xml->writeAttribute('s', $seconds % 86400 === 0 ? '2' : '3');
                $xml->writeElement('v', (string) ($seconds / 86400 + 25569));
                $xml->endElement();

                continue;
            }
            $xml->writeAttribute('s', (string) $style);
            if (is_int($cell) || is_float($cell)) {
                $xml->writeElement('v', (string) $cell);
            } elseif ($cell !== null && $cell !== '') {
                $xml->writeAttribute('t', 'inlineStr');
                $xml->startElement('is');
                $xml->startElement('t');
                $xml->writeAttribute('xml:space', 'preserve');
                $xml->text(mb_substr((string) preg_replace('/[^\x{9}\x{A}\x{D}\x{20}-\x{D7FF}\x{E000}-\x{FFFD}\x{10000}-\x{10FFFF}]/u', '', $cell), 0, self::MAX_CELL));
                $xml->endElement();
                $xml->endElement();
            }
            $xml->endElement();
        }
        $xml->endElement();
    }

    /**
     * Excel refuse certains signes, plus de 31 caractères et deux noms égaux.
     *
     * @param  list<string>  $taken
     */
    private static function name(string $title, array $taken): string
    {
        $name = mb_substr(trim((string) preg_replace('/[\\\\\/?*\[\]:\']/u', ' ', $title)), 0, 31);

        return in_array($name, $taken, true) ? mb_substr($name, 0, 27).' '.(count($taken) + 1) : $name;
    }
}
