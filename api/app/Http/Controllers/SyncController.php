<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Services\Conversations;
use App\Services\Notifications;
use App\Services\ReportPresenter;
use App\Services\ReportTemplates;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Données du téléphone. */
class SyncController extends Controller
{
    private const PAGE = 50;

    private const DAYS = 30;

    /** Une transaction ouverte avant la lecture peut se terminer après : on relit un peu en arrière, sans risque de doublon. */
    private const OVERLAP = '1 minute';

    public function bootstrap(ReportTemplates $templates, ReportPresenter $present, Conversations $conversations): JsonResponse
    {
        $templateId = $templates->currentId();
        $recent = $this->mine()->where('report_date', '>=', now()->subDays(self::DAYS)->toDateString())->orderByDesc('report_date')->pluck('id')->all();

        return response()->json([
            'server_time' => now()->utc()->toIso8601ZuluString(), 'cursor' => $this->cursor($this->startingPoint(), null, $templateId),
            'me' => $this->present->me($this->context), 'report_template' => $templates->show($templateId),
            'zones' => DB::table('geographic_zones')->where('is_active', true)->orderBy('name')->get(['id', 'parent_id', 'zone_type', 'code', 'name']),
            'reports' => $present->fulls($recent), 'conversations' => $conversations->since(null),
        ]);
    }

    public function changes(Request $request, ReportTemplates $templates, ReportPresenter $present, Conversations $conversations, Notifications $notifications): JsonResponse
    {
        $cursor = json_decode((string) base64_decode((string) $request->query('cursor')), true);
        if (! is_array($cursor) || ($cursor['org'] ?? null) !== $this->context->organization->id || ! strtotime($cursor['at'] ?? '')
            || strtotime($cursor['at']) < now()->subDays(self::DAYS)->timestamp) {
            throw new ApiException(410, 'SYNC_CURSOR_EXPIRED');
        }
        $start = $this->startingPoint();
        $rows = $this->mine()->when($cursor['id'] ?? null,
            fn (Builder $q, string $id) => $q->whereRaw('(updated_at, id) > (?::timestamptz, ?::uuid)', [$cursor['at'], $id]),
            fn (Builder $q) => $q->where('updated_at', '>=', $cursor['at']))
            ->orderBy('updated_at')->orderBy('id')->limit(self::PAGE + 1)->get(['id', 'updated_at']);
        $more = $rows->count() > self::PAGE;
        $rows = $rows->take(self::PAGE);
        $templateId = $templates->currentId();

        return response()->json([
            'server_time' => now()->utc()->toIso8601ZuluString(), 'has_more' => $more,
            'cursor' => $more ? $this->cursor($rows->last()->updated_at, $rows->last()->id, $templateId) : $this->cursor($start, null, $templateId),
            'reports' => $present->fulls($rows->pluck('id')->all()), 'conversations' => $more ? [] : $conversations->since($cursor['at']),
            'notifications' => $more ? [] : $notifications->since($cursor['at']),
            'report_template' => $templateId === ($cursor['template'] ?? null) ? null : $templates->show($templateId),
        ]);
    }

    private function mine(): Builder
    {
        return DB::table('daily_reports')->where('author_id', $this->context->user->id);
    }

    /** Heure de la base : c'est elle qui date les rapports. */
    private function startingPoint(): string
    {
        return DB::scalar('SELECT now() - ?::interval', [self::OVERLAP]);
    }

    private function cursor(string $at, ?string $id, string $templateId): string
    {
        return base64_encode((string) json_encode(['at' => $at, 'id' => $id, 'org' => $this->context->organization->id, 'template' => $templateId]));
    }
}
